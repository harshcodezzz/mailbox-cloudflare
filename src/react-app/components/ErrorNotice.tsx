import { Alert, AlertDescription } from "@/components/ui/alert";

export function ErrorNotice({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{error.message}</AlertDescription>
    </Alert>
  );
}
