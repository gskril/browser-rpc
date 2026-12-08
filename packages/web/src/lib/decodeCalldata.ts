import {
  type AbiFunction,
  type AbiParameter,
  type Hex,
  decodeFunctionData,
  encodeFunctionData,
  isHex,
  slice,
} from 'viem'

// Public signature database (formerly openchain.xyz), CORS-enabled.
// Only the 4-byte selector is sent, never the full calldata.
const SIGNATURE_LOOKUP_URL =
  'https://api.4byte.sourcify.dev/signature-database/v1/lookup'

// Max depth when decoding calldata nested inside `bytes` arguments
// (e.g. multicall(bytes[]), execute(address,uint256,bytes)).
const MAX_NESTING_DEPTH = 3

// Common selectors resolved locally so the most frequent calls decode
// without a network round-trip.
// Signatures here are treated as verified.
const KNOWN_SIGNATURES: Record<string, string> = {
  '0xa9059cbb': 'transfer(address,uint256)',
  '0x095ea7b3': 'approve(address,uint256)',
  '0x23b872dd': 'transferFrom(address,address,uint256)',
  '0x42842e0e': 'safeTransferFrom(address,address,uint256)',
  '0xa22cb465': 'setApprovalForAll(address,bool)',
  '0xd0e30db0': 'deposit()',
  '0x2e1a7d4d': 'withdraw(uint256)',
  '0xac9650d8': 'multicall(bytes[])',
  '0x5ae401dc': 'multicall(uint256,bytes[])',
  '0xf2fde38b': 'transferOwnership(address)',
}

export interface DecodedParam {
  type: string
  value: string | DecodedParam[]
  // Present when a `bytes` value was itself decodable calldata
  call?: DecodedCall
}

export interface DecodedCall {
  signature: string
  // False when the signature only comes from user-submitted database entries
  // (no verified contract uses it), so it may be a spam collision
  verified: boolean
  functionName: string
  args: DecodedParam[]
}

interface SignatureCandidate {
  signature: string
  verified: boolean
}

const signatureCache = new Map<string, Promise<SignatureCandidate[]>>()

function lookupSignatures(selector: string): Promise<SignatureCandidate[]> {
  const known = KNOWN_SIGNATURES[selector]
  if (known) return Promise.resolve([{ signature: known, verified: true }])

  let pending = signatureCache.get(selector)
  if (!pending) {
    pending = fetch(`${SIGNATURE_LOOKUP_URL}?function=${selector}&filter=true`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const matches: { name: string; hasVerifiedContract?: boolean }[] =
          json?.result?.function?.[selector] ?? []
        return (
          matches
            .map((m) => ({
              signature: m.name,
              verified: !!m.hasVerifiedContract,
            }))
            // Verified signatures first
            .sort((a, b) => Number(b.verified) - Number(a.verified))
        )
      })
      .catch(() => {
        // Allow a retry on the next request if the lookup failed
        signatureCache.delete(selector)
        return []
      })
    signatureCache.set(selector, pending)
  }
  return pending
}

/**
 * Parse a canonical signature like `foo(address,(uint256,bytes)[])` into an
 * ABI function. Hand-rolled to avoid pulling viem's human-readable ABI parser
 * into the bundle; canonical signatures never contain names or modifiers.
 */
export function parseSignature(signature: string): AbiFunction {
  const open = signature.indexOf('(')
  if (open <= 0 || !signature.endsWith(')')) {
    throw new Error(`Invalid signature: ${signature}`)
  }
  return {
    type: 'function',
    name: signature.slice(0, open),
    inputs: parseTypeList(signature.slice(open + 1, -1)),
    outputs: [],
    stateMutability: 'nonpayable',
  }
}

function parseTypeList(list: string): AbiParameter[] {
  if (list === '') return []
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < list.length; i++) {
    const char = list[i]
    if (char === '(') depth++
    else if (char === ')') depth--
    else if (char === ',' && depth === 0) {
      parts.push(list.slice(start, i))
      start = i + 1
    }
    if (depth < 0) throw new Error(`Invalid type list: ${list}`)
  }
  if (depth !== 0) throw new Error(`Invalid type list: ${list}`)
  parts.push(list.slice(start))
  return parts.map(parseType)
}

function parseType(type: string): AbiParameter {
  if (type.startsWith('(')) {
    const close = type.lastIndexOf(')')
    const suffix = type.slice(close + 1)
    if (close < 0 || !/^(\[\d*\])*$/.test(suffix)) {
      throw new Error(`Invalid tuple type: ${type}`)
    }
    return {
      type: `tuple${suffix}`,
      components: parseTypeList(type.slice(1, close)),
    }
  }
  if (!/^[a-z0-9]+(\[\d*\])*$/.test(type)) {
    throw new Error(`Invalid type: ${type}`)
  }
  return { type }
}

/**
 * Decode calldata by looking up its selector. A candidate signature is only
 * accepted if re-encoding the decoded arguments reproduces the calldata
 * exactly, which rejects selector collisions and spam signatures.
 */
export async function decodeCalldata(
  data: Hex,
  depth = 0
): Promise<DecodedCall | null> {
  if (depth > MAX_NESTING_DEPTH || !isHex(data) || data.length < 10) {
    return null
  }

  const selector = slice(data, 0, 4).toLowerCase()
  const candidates = await lookupSignatures(selector)

  for (const { signature, verified } of candidates) {
    let abiItem: AbiFunction
    let args: readonly unknown[]
    try {
      abiItem = parseSignature(signature)
      const decoded = decodeFunctionData({ abi: [abiItem], data })
      args = decoded.args ?? []
      const reencoded = encodeFunctionData({ abi: [abiItem], args })
      if (reencoded.toLowerCase() !== data.toLowerCase()) continue
    } catch {
      continue
    }

    return {
      signature,
      verified,
      functionName: abiItem.name,
      args: await Promise.all(
        abiItem.inputs.map((param, i) => formatParam(param, args[i], depth))
      ),
    }
  }

  return null
}

async function formatParam(
  param: AbiParameter,
  value: unknown,
  depth: number
): Promise<DecodedParam> {
  const { type } = param

  // Arrays: T[] or T[N]
  const arrayMatch = type.match(/^(.*)\[\d*\]$/)
  if (arrayMatch && Array.isArray(value)) {
    const itemParam = { ...param, type: arrayMatch[1] } as AbiParameter
    return {
      type,
      value: await Promise.all(
        value.map((item) => formatParam(itemParam, item, depth))
      ),
    }
  }

  if (type === 'tuple' && 'components' in param) {
    const components = param.components
    const values = Array.isArray(value)
      ? value
      : components.map((c) => (value as Record<string, unknown>)[c.name ?? ''])
    return {
      type: `(${components.map((c) => c.type).join(',')})`,
      value: await Promise.all(
        components.map((c, i) => formatParam(c, values[i], depth))
      ),
    }
  }

  if (type === 'bytes' && typeof value === 'string' && isHex(value)) {
    const call = await decodeCalldata(value, depth + 1)
    return { type, value, ...(call ? { call } : {}) }
  }

  return { type, value: String(value) }
}
