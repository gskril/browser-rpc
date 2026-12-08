import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { Address, Hex } from 'viem'
import { useBytecode } from 'wagmi'

import { Button } from '@/components/ui/button'
import type {
  DecodedCall as DecodedCallData,
  DecodedParam,
} from '@/lib/decodeCalldata'

function useDecodedCalldata(data: string, lookup: boolean) {
  return useQuery({
    queryKey: ['decodedCalldata', data, lookup],
    // Lazy-loaded so the ABI coder stays out of the main bundle
    queryFn: async () => {
      const { decodeCalldata } = await import('@/lib/decodeCalldata')
      return decodeCalldata(data as Hex, { lookup })
    },
    enabled: data.length >= 10,
    // Keep showing the built-in result while the Sourcify lookup runs
    placeholderData: (previous) => previous,
    staleTime: Infinity,
    retry: false,
  })
}

/**
 * Calldata of a contract call: decoded view (built-in signatures by default,
 * Sourcify on request), the raw data, and a warning when the recipient has
 * no contract code.
 */
export function CalldataSection({
  to,
  data,
  chainId,
}: {
  to: string
  data: string
  chainId: number
}) {
  const [lookup, setLookup] = useState(false)
  const { data: result, isFetching, refetch } = useDecodedCalldata(data, lookup)
  const { data: bytecode, isSuccess: bytecodeLoaded } = useBytecode({
    address: to as Address,
    chainId,
  })
  const call = result?.call
  const hasNoCode = bytecodeLoaded && !bytecode

  return (
    <>
      {hasNoCode && (
        <div className="border-2 border-amber-500/50 bg-amber-500/10 p-3 text-xs">
          <p className="font-medium tracking-wider text-amber-500 uppercase">
            Recipient is not a contract
          </p>
          <p className="text-muted-foreground mt-1">
            The To address has no code, so this data won't execute anything.
            Check that the address is correct.
          </p>
        </div>
      )}

      <Field label="Function">
        {call && (
          <div className="bg-muted/50 border-border max-h-64 overflow-auto border p-3">
            <DecodedCall call={call} />
          </div>
        )}
        {call && (
          <p className="text-muted-foreground mt-1.5 text-xs">
            {call.source === 'builtin'
              ? 'Guessed from the function selector using a built-in signature.'
              : 'Guessed from the function selector using Sourcify.'}{' '}
            Not checked against the contract at the To address.
          </p>
        )}
        {!call && isFetching && (
          <p className="text-muted-foreground font-mono text-xs">Decoding...</p>
        )}
        {!call && !isFetching && result && lookup && !result.lookupFailed && (
          <p className="text-muted-foreground font-mono text-xs">
            No matching signature found.
          </p>
        )}
        {!call && !isFetching && result && !lookup && (
          <p className="text-muted-foreground font-mono text-xs">
            Unknown function.
          </p>
        )}
        {result?.lookupFailed && !isFetching && (
          <div className="mt-2 flex items-center gap-3">
            <p className="font-mono text-xs text-red-400">
              Couldn't reach Sourcify.
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        )}
        {result?.unresolved && !lookup && (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => setLookup(true)}>
              Decode with Sourcify
            </Button>
            <p className="text-muted-foreground text-xs">
              Sends only the 4-byte selector(s) to api.4byte.sourcify.dev
            </p>
          </div>
        )}
      </Field>

      <Field label={call ? 'Raw Data' : 'Data'}>
        <code className="bg-muted/50 border-border block max-h-32 overflow-auto border p-3 font-mono text-xs break-all">
          {data}
        </code>
      </Field>
    </>
  )
}

function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div>
      <dt className="text-muted-foreground mb-1.5 text-xs font-medium tracking-wider uppercase">
        {label}
      </dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function DecodedCall({ call }: { call: DecodedCallData }) {
  return (
    <div className="font-mono text-xs">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-primary break-all">{call.functionName}</span>
        {call.source === 'sourcify' && !call.hasVerifiedContract && (
          <span className="text-amber-500">
            no verified contract uses this signature
          </span>
        )}
      </div>
      {call.alternatives.length > 0 && (
        <div className="mt-1 border-l-2 border-amber-500 pl-2 text-amber-500">
          Ambiguous selector: {call.alternatives.length + 1} signatures match
          this data. Also matches:
          {call.alternatives.map((signature) => (
            <div key={signature} className="break-all">
              {signature}
            </div>
          ))}
        </div>
      )}
      {call.args.length > 0 && (
        <div className="border-border mt-1 space-y-1 border-l pl-3">
          {call.args.map((arg, i) => (
            <Param key={i} label={String(i)} param={arg} />
          ))}
        </div>
      )}
    </div>
  )
}

function Param({ label, param }: { label: string; param: DecodedParam }) {
  const header = (
    <span className="text-muted-foreground">
      {label} <span className="opacity-70">{param.type}</span>
    </span>
  )

  if (param.call) {
    return (
      <div>
        {header}
        <div className="mt-1">
          <DecodedCall call={param.call} />
        </div>
      </div>
    )
  }

  if (Array.isArray(param.value)) {
    return (
      <div>
        {header}
        {param.value.length === 0 ? (
          <span className="text-muted-foreground"> []</span>
        ) : (
          <div className="border-border mt-1 space-y-1 border-l pl-3">
            {param.value.map((item, i) => (
              <Param key={i} label={`[${i}]`} param={item} />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-wrap gap-x-2">
      {header}
      <span className="text-foreground break-all">{param.value}</span>
    </div>
  )
}
