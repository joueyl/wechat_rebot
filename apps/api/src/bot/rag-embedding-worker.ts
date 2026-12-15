import { parentPort } from 'node:worker_threads';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';

type LoadFeatureExtractor = (
  task: 'feature-extraction',
  model: string,
  options: {
    device: 'cpu';
    dtype: 'q8';
    revision: string;
    session_options: { intraOpNumThreads: number; interOpNumThreads: number };
  },
) => Promise<FeatureExtractionPipeline>;

let extractor: Promise<FeatureExtractionPipeline> | undefined;
parentPort?.on('message', (input: string[]) => {
  void (async () => {
    try {
      extractor ??= import('@huggingface/transformers').then(({ pipeline }) =>
        (pipeline as unknown as LoadFeatureExtractor)(
          'feature-extraction',
          'onnx-community/bge-small-zh-v1.5-ONNX',
          {
            device: 'cpu',
            dtype: 'q8',
            revision: '9507db33464b5da99a532ac26b2a251767cbc62b',
            session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 },
          },
        ),
      );
      const run = await extractor;
      const result = await run(input, { pooling: 'cls', normalize: true });
      parentPort?.postMessage(result.tolist());
    } catch {
      extractor = undefined;
      parentPort?.postMessage(null);
    }
  })();
});
