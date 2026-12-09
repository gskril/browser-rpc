import {
  type AbiFunction,
  type AbiParameter,
  type Hex,
  decodeFunctionData,
  encodeFunctionData,
  isHex,
  slice,
} from 'viem'

import { COMMON_SIGNATURES } from './commonSignatures'

// Public signature database (formerly openchain.xyz), CORS-enabled. Only
// queried after the user explicitly asks for it, and only the 4-byte
// selector is sent, never the full calldata.
const SIGNATURE_LOOKUP_URL =
  'https://api.4byte.sourcify.dev/signature-database/v1/lookup'
const SIGNATURE_LOOKUP_TIMEOUT_MS = 5_000

// Max depth when decoding calldata nested inside `bytes` arguments
// (e.g. multicall(bytes[]), execute(address,uint256,bytes)).
const MAX_NESTING_DEPTH = 3

export type SignatureSource = 'builtin' | 'sourcify'

export interface DecodedParam {
  type: string
  value: string | DecodedParam[]
  // Present when a `bytes` value was itself decodable calldata
  call?: DecodedCall
}

export interface DecodedCall {
  signature: string
  functionName: string
  source: SignatureSource
  // Other signatures that also decode and re-encode this exact calldata.
  // Non-empty means the selector is ambiguous.
  alternatives: string[]
  args: DecodedParam[]
}

export interface DecodeOptions {
  // Query the Sourcify signature database for selectors not built in
  lookup: boolean
}

export interface DecodeResult {
  call: DecodedCall | null
  // Some selector (top-level or nested) could not be resolved
  unresolved: boolean
  // A Sourcify request failed or timed out
  lookupFailed: boolean
}

interface SignatureCandidate {
  signature: string
  source: SignatureSource
  // Some contract verified on Sourcify uses this exact signature. Only used
  // to rank candidates: it's cheap to fake, so it isn't shown as a trust
  // signal. Ambiguity is caught by the re-encode check instead.
  hasVerifiedContract: boolean
}

interface DecodeContext extends DecodeOptions {
  unresolved: boolean
  lookupFailed: boolean
}

// Successful lookups only; failures are retried on the next request
const signatureCache = new Map<string, Promise<SignatureCandidate[] | null>>()

function fetchSignatures(
  selector: string
): Promise<SignatureCandidate[] | null> {
  let pending = signatureCache.get(selector)
  if (!pending) {
    pending = fetch(
      `${SIGNATURE_LOOKUP_URL}?function=${selector}&filter=true`,
      { signal: AbortSignal.timeout(SIGNATURE_LOOKUP_TIMEOUT_MS) }
    )
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((json) => {
        const matches: { name: string; hasVerifiedContract?: boolean }[] =
          json?.result?.function?.[selector] ?? []
        return (
          matches
            .map((m) => ({
              signature: m.name,
              source: 'sourcify' as const,
              hasVerifiedContract: !!m.hasVerifiedContract,
            }))
            // Signatures used by verified contracts first
            .sort(
              (a, b) =>
                Number(b.hasVerifiedContract) - Number(a.hasVerifiedContract)
            )
        )
      })
      .catch(() => {
        signatureCache.delete(selector)
        return null
      })
    signatureCache.set(selector, pending)
  }
  return pending
}

async function getCandidates(
  selector: string,
  ctx: DecodeContext
): Promise<SignatureCandidate[]> {
  const known = COMMON_SIGNATURES[selector]
  if (known) {
    return [{ signature: known, source: 'builtin', hasVerifiedContract: true }]
  }
  if (!ctx.lookup) return []

  const candidates = await fetchSignatures(selector)
  if (candidates === null) {
    ctx.lookupFailed = true
    return []
  }
  return candidates
}

/**
 * Parse a canonical signature like `foo(address,(uint256,bytes)[])` into an
 * ABI function. Hand-rolled to avoid pulling viem's human-readable ABI parser
 * into the bundle; canonical signatures never contain names or modifiers.
 */
export function parseSignature(signature: string): AbiFunction {
  const open = signature.indexOf('(')
  const name = signature.slice(0, open)
  // Database entries are user-submitted: reject anything that isn't a plain
  // Solidity identifier (e.g. invisible bidi characters or look-alike letters
  // used to impersonate another function name).
  if (
    open <= 0 ||
    signature.length > 1024 ||
    !signature.endsWith(')') ||
    !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
  ) {
    throw new Error(`Invalid signature: ${signature}`)
  }
  return {
    type: 'function',
    name,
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
 * Decode calldata from its 4-byte selector. Built-in signatures are always
 * used; the Sourcify database is only queried when `lookup` is set.
 *
 * A candidate signature is only accepted if re-encoding the decoded
 * arguments reproduces the calldata exactly, which rejects most spam
 * signatures. Signatures with compatible types can still both match, so all
 * matches are collected and extra ones are reported as `alternatives`.
 */
export async function decodeCalldata(
  data: Hex,
  options: DecodeOptions
): Promise<DecodeResult> {
  const ctx: DecodeContext = {
    ...options,
    unresolved: false,
    lookupFailed: false,
  }
  const call = await decodeCall(data, 0, ctx)
  return { call, unresolved: ctx.unresolved, lookupFailed: ctx.lookupFailed }
}

async function decodeCall(
  data: Hex,
  depth: number,
  ctx: DecodeContext
): Promise<DecodedCall | null> {
  if (depth > MAX_NESTING_DEPTH || !isHex(data) || data.length < 10) {
    return null
  }

  const selector = slice(data, 0, 4).toLowerCase()
  const candidates = await getCandidates(selector, ctx)

  const matches: {
    candidate: SignatureCandidate
    abiItem: AbiFunction
    args: readonly unknown[]
  }[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (seen.has(candidate.signature)) continue
    seen.add(candidate.signature)
    try {
      const abiItem = parseSignature(candidate.signature)
      const decoded = decodeFunctionData({ abi: [abiItem], data })
      const args = decoded.args ?? []
      const reencoded = encodeFunctionData({ abi: [abiItem], args })
      if (reencoded.toLowerCase() !== data.toLowerCase()) continue
      matches.push({ candidate, abiItem, args })
    } catch {
      continue
    }
  }

  const [best, ...rest] = matches
  if (!best) {
    ctx.unresolved = true
    return null
  }

  return {
    signature: best.candidate.signature,
    functionName: best.abiItem.name,
    source: best.candidate.source,
    alternatives: rest.map((m) => m.candidate.signature),
    args: await Promise.all(
      best.abiItem.inputs.map((param, i) =>
        formatParam(param, best.args[i], depth, ctx)
      )
    ),
  }
}

async function formatParam(
  param: AbiParameter,
  value: unknown,
  depth: number,
  ctx: DecodeContext
): Promise<DecodedParam> {
  const { type } = param

  // Arrays: T[] or T[N]
  const arrayMatch = type.match(/^(.*)\[\d*\]$/)
  if (arrayMatch && Array.isArray(value)) {
    const itemParam = { ...param, type: arrayMatch[1] } as AbiParameter
    return {
      type,
      value: await Promise.all(
        value.map((item) => formatParam(itemParam, item, depth, ctx))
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
        components.map((c, i) => formatParam(c, values[i], depth, ctx))
      ),
    }
  }

  if (type === 'bytes' && typeof value === 'string' && isHex(value)) {
    const call = await decodeCall(value, depth + 1, ctx)
    return { type, value, ...(call ? { call } : {}) }
  }

  return { type, value: String(value) }
}
