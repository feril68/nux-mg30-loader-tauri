<script lang="ts">
  import "../app.css";
  import { onMount, type Snippet } from "svelte";
  import { recordDiagnostic } from "$lib/diagnostics";
  import { mg30Store } from "$lib/mg30/mg30State.svelte";

  let { children }: { children: Snippet } = $props();

  // Nothing here should be able to crash a page silently: record the failure
  // for the error page's diagnostics report and surface it in the activity strip.
  onMount(() => {
    const report = (kind: "error" | "rejection", message: string, error: unknown) => {
      recordDiagnostic(kind, message, error);
      mg30Store.notify("error", `Unexpected error: ${message}`);
    };

    const onError = (event: ErrorEvent) => {
      report("error", event.message || "Unknown error", event.error);
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason: unknown = event.reason;
      report("rejection", reason instanceof Error ? reason.message : String(reason), reason);
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  });
</script>

{@render children()}
