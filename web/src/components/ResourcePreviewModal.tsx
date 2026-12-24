import React, { useEffect, useRef, useState } from "react";
import { fetchResourceMeta } from "../api/resources.js";
import { useAsync } from "../hooks/useAsync.js";
import { ErrorBanner } from "./ErrorBanner.js";
import { ExplorerLink } from "./ExplorerLink.js";
import { ModalDialog } from "./ModalDialog.js";

interface ResourcePreviewModalProps {
  resourceId: string;
  onClose: () => void;
  onCopyUrl?: (url: string) => void;
  /** Open the in-browser purchase flow for this resource (issue #219). */
  onBuy?: () => void;
  /** Navigate to the dedicated deep-linkable resource page (#370). */
  onOpenFullPage?: () => void;
}

// ---------------------------------------------------------------------------
// LazyImage – renders with a skeleton placeholder until the image has loaded.
// Falls back to a text placeholder when src is missing or the load fails.
// ---------------------------------------------------------------------------

interface LazyImageProps {
  src?: string | null;
  alt: string;
  className?: string;
}

function LazyImage({ src, alt, className = "" }: LazyImageProps) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  // Use IntersectionObserver to defer the src assignment until the element
  // enters the viewport, avoiding any network fetch before it is visible.
  useEffect(() => {
    if (!src || !imgRef.current) return;

    const img = imgRef.current;
    let observer: IntersectionObserver | null = null;

    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            img.src = src;
            observer?.disconnect();
          }
        },
        { threshold: 0.1 },
      );
      observer.observe(img);
    } else {
      // Fallback for environments without IntersectionObserver (e.g. jsdom).
      img.src = src;
    }

    return () => observer?.disconnect();
  }, [src]);

  if (!src || errored) {
    return (
      <div
        aria-label={alt}
        className={`flex items-center justify-center rounded-lg bg-gray-100 dark:bg-gray-900 text-gray-400 dark:text-gray-600 text-xs ${className}`}
      >
        No preview
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-lg ${className}`}>
      {/* Skeleton shown until image loads */}
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gray-200 dark:bg-gray-700 rounded-lg"
        />
      )}
      <img
        ref={imgRef}
        alt={alt}
        loading="lazy"
        onLoad={() => setLoaded(true)}
        onError={() => setErrored(true)}
        className={`w-full h-full object-cover transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// On-chain provenance helpers (#381)
// ---------------------------------------------------------------------------

type ProvenanceState = "verified" | "pending" | "unverified" | "flagged" | "disputed";

function resolveProvenanceState(data: {
  verificationStatus?: string;
  onchainStatus?: string;
  flagged?: boolean;
  disputed?: boolean;
}): ProvenanceState {
  if (data.flagged) return "flagged";
  if (data.disputed) return "disputed";
  const status = (data.verificationStatus ?? "").toLowerCase();
  if (status === "verified" || status === "approved") return "verified";
  if (status === "pending" || status === "review") return "pending";
  if (status === "flagged") return "flagged";
  if (status === "disputed") return "disputed";
  return "unverified";
}

const PROVENANCE_BADGE: Record<ProvenanceState, { label: string; className: string }> = {
  verified: {
    label: "Verified",
    className: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
  },
  pending: {
    label: "Pending verification",
    className: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300",
  },
  unverified: {
    label: "Unverified",
    className: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
  },
  flagged: {
    label: "Flagged",
    className: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
  },
  disputed: {
    label: "Disputed",
    className: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
  },
};

function truncateHash(hash: string, head = 8, tail = 6): string {
  if (hash.length <= head + tail + 1) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable – silently ignore.
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copy ${label}`}
      className="ml-1 rounded px-1.5 py-0.5 text-xs text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-900/40"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

// ---------------------------------------------------------------------------
// ResourcePreviewModal
// ---------------------------------------------------------------------------

export function ResourcePreviewModal({
  resourceId,
  onClose,
  onCopyUrl,
  onBuy,
  onOpenFullPage,
}: ResourcePreviewModalProps) {
  // Fetch is initiated only when the modal mounts (i.e. when it opens), so
  // content is loaded on-demand, not before the modal is rendered (#310).
  const { status, data, error, retry } = useAsync(
    (signal) => fetchResourceMeta(resourceId, signal),
    [resourceId],
  );

  const provenanceState = data ? resolveProvenanceState(data) : "unverified";
  const badge = PROVENANCE_BADGE[provenanceState];

  return (
    <ModalDialog
      title="Resource Preview"
      titleId="preview-title"
      describedBy={data?.description ? "preview-desc" : undefined}
      onClose={onClose}
      closeLabel="Close preview"
      maxWidthClassName="max-w-lg"
      titleClassName="text-xl font-bold text-gray-900 dark:text-gray-100"
      className="overflow-hidden"
    >
      <div className="mt-4">
        {/* Skeleton placeholder while loading (#310) */}
        {(status === "idle" || status === "loading") && (
          <div role="status" aria-busy="true" aria-label="Loading preview…" className="space-y-3">
            {/* Thumbnail skeleton */}
            <div className="h-32 w-full animate-pulse rounded-lg bg-gray-200 dark:bg-gray-700" />
            {/* Title skeleton */}
            <div className="h-5 w-3/4 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
            {/* Meta skeletons */}
            <div className="h-4 w-1/2 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-4 w-full animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
            <span className="sr-only">Loading preview…</span>
          </div>
        )}

        {status === "error" && (
          <ErrorBanner message={error ?? "Failed to load resource preview."} onRetry={retry} />
        )}

        {status === "success" && data && (
          <div className="space-y-4">
            {/* Lazy-loaded thumbnail (#310) */}
            {data.thumbnailUrl && (
              <LazyImage
                src={data.thumbnailUrl}
                alt={`${data.title} thumbnail`}
                className="h-32 w-full"
              />
            )}

            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                {data.title}
              </h3>
              {data.publisherName && (
                <p className="text-sm text-gray-500 dark:text-gray-400">by {data.publisherName}</p>
              )}
            </div>

            <div>
              <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">Description</h4>
              {data.description ? (
                <p id="preview-desc" className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                  {data.description}
                </p>
              ) : (
                <p
                  id="preview-desc"
                  className="mt-1 text-sm italic text-gray-400 dark:text-gray-500"
                >
                  No description provided.
                </p>
              )}
            </div>

            {/* Explicit warning callouts for flagged / disputed / unverified (#381) */}
            {provenanceState === "flagged" && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300"
              >
                <strong>Warning:</strong> This resource has been flagged for review. Proceed with caution.
              </div>
            )}
            {provenanceState === "disputed" && (
              <div
                role="alert"
                className="rounded-lg border border-orange-300 bg-orange-50 p-3 text-sm text-orange-800 dark:border-orange-800 dark:bg-orange-900/30 dark:text-orange-300"
              >
                <strong>Warning:</strong> This resource is currently disputed. Verify provenance before purchasing.
              </div>
            )}
            {provenanceState === "unverified" && (
              <div
                role="alert"
                className="rounded-lg border border-gray-300 bg-gray-50 p-3 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
              >
                <strong>Note:</strong> This resource has not been verified on-chain.
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 rounded-lg bg-gray-50 p-4 dark:bg-gray-900">
              <div>
                <p className="text-xs font-medium uppercase text-gray-500 dark:text-gray-400">
                  Price
                </p>
                <p className="mt-1 font-medium text-indigo-600 dark:text-indigo-400">
                  {data.price} USDC
                </p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase text-gray-500 dark:text-gray-400">
                  Type
                </p>
                <p className="mt-1 font-medium text-gray-900 dark:text-gray-100">
                  {data.resourceType}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase text-gray-500 dark:text-gray-400">
                  Verification
                </p>
                <div className="mt-1 flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>
              </div>
              <div>
                <p className="text-xs font-medium uppercase text-gray-500 dark:text-gray-400">
                  On-chain Status
                </p>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="font-medium text-gray-900 dark:text-gray-100">
                    {data.onchainStatus === "none" ? "not on-chain" : data.onchainStatus}
                  </span>
                  {data.onchainStatus === "registered" && data.onchainTxHash && (
                    <ExplorerLink
                      type="tx"
                      value={data.onchainTxHash}
                      className="text-xs text-indigo-500 hover:text-indigo-600 dark:text-indigo-400 dark:hover:text-indigo-300"
                    >
                      ↗
                    </ExplorerLink>
                  )}
                </div>
              </div>
            </div>

            {/* On-chain provenance details (#381) */}
            <div className="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
              <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">
                On-chain Provenance
              </h4>
              <dl className="mt-2 space-y-2 text-xs">
                {data.attestationHash && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-gray-500 dark:text-gray-400">Attestation hash</dt>
                    <dd className="flex items-center font-mono text-gray-900 dark:text-gray-100">
                      <span title={data.attestationHash}>{truncateHash(data.attestationHash)}</span>
                      <CopyButton value={data.attestationHash} label="attestation hash" />
                    </dd>
                  </div>
                )}
                {data.contentSha256 && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-gray-500 dark:text-gray-400">Content SHA-256</dt>
                    <dd className="flex items-center font-mono text-gray-900 dark:text-gray-100">
                      <span title={data.contentSha256}>{truncateHash(data.contentSha256)}</span>
                      <CopyButton value={data.contentSha256} label="content SHA-256" />
                    </dd>
                  </div>
                )}
                {data.verifiedAt && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-gray-500 dark:text-gray-400">Verified at</dt>
                    <dd className="text-gray-900 dark:text-gray-100">
                      {new Date(data.verifiedAt).toLocaleString()}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-gray-500 dark:text-gray-400">Metadata freeze</dt>
                  <dd
                    className={
                      data.metadataFrozen
                        ? "font-medium text-blue-700 dark:text-blue-300"
                        : "text-gray-900 dark:text-gray-100"
                    }
                  >
                    {data.metadataFrozen ? "Frozen" : "Not frozen"}
                  </dd>
                </div>
                {data.onchainTxHash && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-gray-500 dark:text-gray-400">Registration tx</dt>
                    <dd className="flex items-center font-mono text-gray-900 dark:text-gray-100">
                      <span title={data.onchainTxHash}>{truncateHash(data.onchainTxHash)}</span>
                      <CopyButton value={data.onchainTxHash} label="registration transaction hash" />
                      <ExplorerLink
                        type="tx"
                        value={data.onchainTxHash}
                        className="ml-1 text-xs text-indigo-500 hover:text-indigo-600 dark:text-indigo-400 dark:hover:text-indigo-300"
                      >
                        ↗
                      </ExplorerLink>
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Fee breakdown preview (#381) */}
            <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-900">
              <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Fee Breakdown
              </h4>
              <dl className="mt-2 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-gray-500 dark:text-gray-400">Resource price</dt>
                  <dd className="text-gray-900 dark:text-gray-100">{data.price} USDC</dd>
                </div>
                {typeof data.platformFee === "number" && (
                  <div className="flex items-center justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">Platform fee</dt>
                    <dd className="text-gray-900 dark:text-gray-100">{data.platformFee} USDC</dd>
                  </div>
                )}
                {typeof data.royalty === "number" && (
                  <div className="flex items-center justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">Royalty</dt>
                    <dd className="text-gray-900 dark:text-gray-100">{data.royalty} USDC</dd>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-gray-200 pt-1 font-medium dark:border-gray-700">
                  <dt className="text-gray-700 dark:text-gray-300">Total</dt>
                  <dd className="text-indigo-600 dark:text-indigo-400">
                    {(
                      Number(data.price) +
                      (typeof data.platformFee === "number" ? data.platformFee : 0) +
                      (typeof data.royalty === "number" ? data.royalty : 0)
                    ).toFixed(2)}{" "}
                    USDC
                  </dd>
                </div>
              </dl>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {onBuy && (
                <button
                  type="button"
                  onClick={onBuy}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Buy for {data.price} USDC
                </button>
              )}
              {onOpenFullPage && (
                <button
                  type="button"
                  onClick={onOpenFullPage}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
                >
                  Open full page
                </button>
              )}
              {onCopyUrl && (
                <button
                  type="button"
                  onClick={() => onCopyUrl(window.location.href)}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
                >
                  Copy link
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
