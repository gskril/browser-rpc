import { useQuery } from '@tanstack/react-query'
import type { Hex } from 'viem'

import type {
  DecodedCall as DecodedCallData,
  DecodedParam,
} from '@/lib/decodeCalldata'

export function useDecodedCalldata(data: string | undefined) {
  return useQuery({
    queryKey: ['decodedCalldata', data],
    // Lazy-loaded so the ABI coder stays out of the main bundle
    queryFn: async () => {
      const { decodeCalldata } = await import('@/lib/decodeCalldata')
      return decodeCalldata(data as Hex)
    },
    enabled: !!data && data.length >= 10,
    staleTime: Infinity,
    retry: false,
  })
}

export function DecodedCall({ call }: { call: DecodedCallData }) {
  return (
    <div className="font-mono text-xs">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-primary break-all">{call.functionName}</span>
        {!call.verified && (
          <span
            className="text-amber-500"
            title="This signature isn't used by any verified contract, so it may be a spoofed selector collision"
          >
            unverified signature
          </span>
        )}
      </div>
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
