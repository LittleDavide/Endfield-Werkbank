import {
  createWorkerHandler,
  type WorkerRequest,
  type WorkerResponse,
} from './workerProtocol';

const scope = globalThis as unknown as {
  postMessage(message: WorkerResponse): void;
  addEventListener(
    name: 'message',
    listener: (event: { data: WorkerRequest }) => void,
  ): void;
};

const handle = createWorkerHandler(
  (message) => scope.postMessage(message),
  () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
);
scope.addEventListener('message', ({ data }) => void handle(data));
