import React from "react";

interface Props {
  onchainStatus: "none" | "pending" | "registered" | "failed";
  className?: string;
  attestationHash?: string;
  contentSha256?: string;
  metadataFrozen?: boolean;
  flagged?: boolean;
  disputed?: boolean;
  registrationTxHash?: string;
}

const STATUS_CONFIG = {
  none: {
    label: "Not on-chain",
    className: "bg-gray-100 text-gray-600 border-gray-200",
    icon: "○",
  },
  pending: {
    label: "Registration pending",
    className: "bg-yellow-100 text-yellow-700 border-yellow-200",
    icon: "⏳",
  },
  registered: {
    label: "Verified on-chain",
    className: "bg-green-100 text-green-700 border-green-200",
    icon: "✓",
  },
  failed: {
    label: "Registration failed",
    className: "bg-red-100 text-red-700 border-red-200",
    icon: "✗",
  },
} as const;

function truncateHash(hash: string): string {
  if (hash.length <= 14) return hash;
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

export function VerifiedOnChainBadge({
  onchainStatus,
  className = "",
  attestationHash,
  contentSha256,
  metadataFrozen,
  flagged,
  disputed,
  registrationTxHash,
}: Props) {
  const config = STATUS_CONFIG[onchainStatus];
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    if (!registrationTxHash) return;
    try {
      await navigator.clipboard.writeText(registrationTxHash);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const hasDetails =
    attestationHash || contentSha256 || metadataFrozen !== undefined || registrationTxHash;

  return (
    <div className={`inline-flex flex-col gap-1 ${className}`}>
      <div className="flex flex-wrap items-center gap-1">
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium ${config.className}`}
          title={config.label}
        >
          <span className="text-sm">{config.icon}</span>
          {config.label}
        </span>
        {metadataFrozen && (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-100 px-2 py-1 text-xs font-medium text-blue-700"
            title="Metadata is frozen on-chain"
          >
            🔒 Frozen
          </span>
        )}
        {flagged && (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2 py-1 text-xs font-medium text-red-700"
            title="Resource has been flagged"
          >
            ⚠ Flagged
          </span>
        )}
        {disputed && (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-100 px-2 py-1 text-xs font-medium text-orange-700"
            title="Resource is under dispute"
          >
            ⚖ Disputed
          </span>
        )}
      </div>

      {hasDetails && (
        <div className="flex flex-col gap-0.5 text-[11px] text-gray-600">
          {attestationHash && (
            <span title={attestationHash}>
              Attestation: <code className="font-mono">{truncateHash(attestationHash)}</code>
            </span>
          )}
          {contentSha256 && (
            <span title={contentSha256}>
              SHA-256: <code className="font-mono">{truncateHash(contentSha256)}</code>
            </span>
          )}
          {registrationTxHash && (
            <span className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="rounded border border-gray-200 px-1.5 py-0.5 text-[11px] text-gray-700 hover:bg-gray-50"
              >
                {copied ? "Copied" : "Copy tx"}
              </button>
              <a
                href={`https://stellar.expert/explorer/public/tx/${registrationTxHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 underline hover:text-blue-700"
              >
                View on Stellar Explorer
              </a>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
