import {
  CreateFunctionCommand,
  DeleteFunctionCommand,
  GetFunctionCommand,
  InvokeCommand,
  LambdaClient,
  ListFunctionsCommand,
  UpdateFunctionCodeCommand,
  UpdateFunctionConfigurationCommand,
  type Runtime,
} from '@aws-sdk/client-lambda';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

export interface LambdaFunctionSummary {
  functionName: string;
  functionArn: string;
  runtime: string;
  handler: string;
  memorySize: number;
  timeout: number;
  codeSize: number;
  lastModified: string;
  description: string;
  role: string;
  architectures: string[];
  state?: string;
  envKeys: string[];
}

export interface LambdaFunctionDetail extends LambdaFunctionSummary {
  stateReason?: string;
  ephemeralStorageMb: number;
  envVariables: Record<string, string>;
  layers: string[];
  tags: Record<string, string>;
}

export interface LambdaInvokeResult {
  statusCode: number;
  executedVersion?: string;
  functionError?: string;
  payload: unknown;
  rawPayload: string;
  logs: string;
  durationMs: number;
}

// Pure-TS CRC32 + stored single-file ZIP builder (zero external dependencies)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildSingleFileZip(filename: string, content: string): Buffer {
  const nameBuf = Buffer.from(filename, 'utf-8');
  const dataBuf = Buffer.from(content, 'utf-8');
  const crc = crc32(dataBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
  localHeader.writeUInt16LE(20, 4); // Version needed
  localHeader.writeUInt16LE(0, 6); // Flags
  localHeader.writeUInt16LE(0, 8); // Compression: 0 = stored
  localHeader.writeUInt16LE(0, 10); // Mod time
  localHeader.writeUInt16LE(0, 12); // Mod date
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(dataBuf.length, 18);
  localHeader.writeUInt32LE(dataBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const centralOffset = localHeader.length + dataBuf.length;
  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(0, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(dataBuf.length, 20);
  centralHeader.writeUInt32LE(dataBuf.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(0, 42); // Local header offset
  nameBuf.copy(centralHeader, 46);

  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(1, 8);
  endRecord.writeUInt16LE(1, 10);
  endRecord.writeUInt32LE(centralHeader.length, 12);
  endRecord.writeUInt32LE(centralOffset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([localHeader, dataBuf, centralHeader, endRecord]);
}

export async function listLambdaFunctions(
  credentials: AwsCredentialsInput,
): Promise<LambdaFunctionSummary[]> {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const res = await client.send(new ListFunctionsCommand({ MaxItems: 50 }));

  return (res.Functions ?? []).map((fn) => ({
    functionName: fn.FunctionName ?? 'unknown',
    functionArn: fn.FunctionArn ?? '',
    runtime: fn.Runtime ?? 'container/custom',
    handler: fn.Handler ?? '-',
    memorySize: fn.MemorySize ?? 128,
    timeout: fn.Timeout ?? 3,
    codeSize: fn.CodeSize ?? 0,
    lastModified: fn.LastModified ?? '',
    description: fn.Description ?? '',
    role: fn.Role ?? '',
    architectures: fn.Architectures ?? ['x86_64'],
    state: fn.State,
    envKeys: Object.keys(fn.Environment?.Variables ?? {}),
  }));
}

export async function getLambdaFunctionDetail(
  credentials: AwsCredentialsInput,
  functionName: string,
): Promise<LambdaFunctionDetail> {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const res = await client.send(new GetFunctionCommand({ FunctionName: functionName }));
  const cfg = res.Configuration;
  const envVariables = cfg?.Environment?.Variables ?? {};

  return {
    functionName: cfg?.FunctionName ?? functionName,
    functionArn: cfg?.FunctionArn ?? '',
    runtime: cfg?.Runtime ?? 'container/custom',
    handler: cfg?.Handler ?? '-',
    memorySize: cfg?.MemorySize ?? 128,
    timeout: cfg?.Timeout ?? 3,
    codeSize: cfg?.CodeSize ?? 0,
    lastModified: cfg?.LastModified ?? '',
    description: cfg?.Description ?? '',
    role: cfg?.Role ?? '',
    architectures: cfg?.Architectures ?? ['x86_64'],
    state: cfg?.State ?? 'Active',
    stateReason: cfg?.StateReason,
    ephemeralStorageMb: cfg?.EphemeralStorage?.Size ?? 512,
    envKeys: Object.keys(envVariables),
    envVariables,
    layers: (cfg?.Layers ?? []).map((l) => l.Arn ?? '').filter(Boolean),
    tags: res.Tags ?? {},
  };
}

export async function invokeLambdaFunction(
  credentials: AwsCredentialsInput,
  functionName: string,
  payloadObj: unknown,
  invocationType: 'RequestResponse' | 'Event' | 'DryRun' = 'RequestResponse',
): Promise<LambdaInvokeResult> {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const start = Date.now();

  const res = await client.send(
    new InvokeCommand({
      FunctionName: functionName,
      InvocationType: invocationType,
      LogType: invocationType === 'RequestResponse' ? 'Tail' : 'None',
      Payload: Buffer.from(JSON.stringify(payloadObj ?? {}), 'utf-8'),
    }),
  );

  const rawPayload = res.Payload
    ? Buffer.from(res.Payload).toString('utf-8')
    : '';

  let parsedPayload: unknown = rawPayload;
  try {
    parsedPayload = rawPayload ? JSON.parse(rawPayload) : null;
  } catch {
    parsedPayload = rawPayload;
  }

  const logs = res.LogResult
    ? Buffer.from(res.LogResult, 'base64').toString('utf-8')
    : '';

  return {
    statusCode: res.StatusCode ?? 200,
    executedVersion: res.ExecutedVersion,
    functionError: res.FunctionError,
    payload: parsedPayload,
    rawPayload,
    logs,
    durationMs: Date.now() - start,
  };
}

export async function updateLambdaConfiguration(
  credentials: AwsCredentialsInput,
  functionName: string,
  params: {
    memorySize?: number;
    timeout?: number;
    description?: string;
    envVariables?: Record<string, string>;
  },
) {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new UpdateFunctionConfigurationCommand({
      FunctionName: functionName,
      ...(params.memorySize !== undefined ? { MemorySize: params.memorySize } : {}),
      ...(params.timeout !== undefined ? { Timeout: params.timeout } : {}),
      ...(params.description !== undefined ? { Description: params.description } : {}),
      ...(params.envVariables !== undefined
        ? { Environment: { Variables: params.envVariables } }
        : {}),
    }),
  );

  return {
    functionName: res.FunctionName ?? functionName,
    memorySize: res.MemorySize ?? 128,
    timeout: res.Timeout ?? 3,
    lastModified: res.LastModified ?? new Date().toISOString(),
  };
}

export async function updateLambdaCode(
  credentials: AwsCredentialsInput,
  functionName: string,
  code: string,
  filename = 'index.mjs',
) {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const zip = buildSingleFileZip(filename, code);
  const res = await client.send(
    new UpdateFunctionCodeCommand({
      FunctionName: functionName,
      ZipFile: zip,
    }),
  );

  return {
    functionName: res.FunctionName ?? functionName,
    codeSize: res.CodeSize ?? zip.byteLength,
    lastModified: res.LastModified ?? new Date().toISOString(),
  };
}

export async function createLambdaFunction(
  credentials: AwsCredentialsInput,
  params: {
    functionName: string;
    roleArn: string;
    runtime: 'nodejs20.x' | 'nodejs22.x' | 'python3.12';
    code: string;
    description?: string;
  },
) {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const isPython = params.runtime.startsWith('python');
  const filename = isPython ? 'lambda_function.py' : 'index.mjs';
  const handler = isPython ? 'lambda_function.lambda_handler' : 'index.handler';
  const zip = buildSingleFileZip(filename, params.code);

  const res = await client.send(
    new CreateFunctionCommand({
      FunctionName: params.functionName,
      Role: params.roleArn,
      Runtime: params.runtime as Runtime,
      Handler: handler,
      Code: { ZipFile: zip },
      Description: params.description || 'Created via AWS Platform',
      Timeout: 10,
      MemorySize: 128,
    }),
  );

  return {
    functionName: res.FunctionName ?? params.functionName,
    functionArn: res.FunctionArn ?? '',
    runtime: res.Runtime ?? params.runtime,
  };
}

export async function deleteLambdaFunction(
  credentials: AwsCredentialsInput,
  functionName: string,
): Promise<void> {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  await client.send(new DeleteFunctionCommand({ FunctionName: functionName }));
}
