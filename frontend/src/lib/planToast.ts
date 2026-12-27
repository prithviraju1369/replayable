// The error of a failed action, as a toast: the given words, else the server's, else the fallback.
// (The file keeps this name so that imports stay the same as they are.)
import { toast } from 'sonner';

export function toastError(err: any, fallback: string, opts?: Parameters<typeof toast.error>[1], said?: string) {
  toast.error(said || err?.message || fallback, opts);
}
