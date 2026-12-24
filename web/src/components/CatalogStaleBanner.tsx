import { useNetworkCheck } from "../hooks/useNetworkCheck";

interface Props {
  syncedAt: Date | null;
}

/** Shown when the catalog is served from cache (offline or network failure). */
export function CatalogStaleBanner({ syncedAt }: Props) {
  const { isMismatch, expectedNetwork, connectedNetwork } = useNetworkCheck();

  const label = syncedAt
    ? `Showing cached catalog from ${syncedAt.toLocaleString()}. Connect to refresh.`
    : "Showing cached catalog. Connect to refresh.";

  return (
    <>
      {isMismatch && (
        <div
          role="alert"
          aria-live="assertive"
          className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
        >
          <span className="font-medium">Wrong network.</span> Expected{" "}
          <span className="font-semibold">{expectedNetwork}</span>, but wallet is connected to{" "}
          <span className="font-semibold">{connectedNetwork}</span>. Switch your wallet to{" "}
          <span className="font-semibold">{expectedNetwork}</span> to sign transactions.
        </div>
      )}
      <div
        role="status"
        className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
      >
        <span className="font-medium">Offline — catalog may be outdated.</span> {label}
      </div>
    </>
  );
}
