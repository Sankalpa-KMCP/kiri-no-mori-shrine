import { ChunkGenRequest, generateChunkData } from './ChunkGenerator';

self.onmessage = (e: MessageEvent<ChunkGenRequest>) => {
  const result = generateChunkData(e.data);
  const transferables: Transferable[] = [
    result.positions.buffer,
    result.normals.buffer,
    result.colors.buffer,
    result.uvs.buffer,
    result.indices.buffer,
    result.cedarMatrices.buffer,
    result.mapleMatrices.buffer,
    result.bambooMatrices.buffer,
    result.boulderMatrices.buffer,
    result.landmarkMatrices.buffer,
    result.colliders.buffer,
  ];
  (self as unknown as { postMessage: (msg: unknown, transfer: Transferable[]) => void }).postMessage(
    result,
    transferables
  );
};
