/** A plain link: the browser saves the file. Made on request, never kept. */
export function DownloadPdf({ tenancyId }: { tenancyId: string }) {
  return (
    <div className="space-y-1">
      <a
        href={`/owner/residents/${tenancyId}/pdf`}
        className="flex min-h-12 w-full items-center justify-center rounded-md border border-line-strong bg-surface px-4 text-base font-semibold"
      >
        Download PDF
      </a>
      <p className="text-sm text-ink-muted">
        Their details and documents, in one file. Each download is recorded.
      </p>
    </div>
  );
}
