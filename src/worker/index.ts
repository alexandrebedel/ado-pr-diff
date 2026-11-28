import { handle, type WorkRequest } from './handle';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ id: number; request: WorkRequest }>) => void) | null;
  postMessage(message: unknown): void;
};

scope.onmessage = (event) => {
  const { id, request } = event.data;
  try {
    scope.postMessage({ id, result: handle(request) });
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
