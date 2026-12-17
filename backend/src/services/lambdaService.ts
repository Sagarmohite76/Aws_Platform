import {
  GetFunctionCommand,
  InvokeCommand,
  LambdaClient,
  ListFunctionsCommand,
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

export interface LambdaInvokeResult {
  statusCode: number;
  executedVersion?: string;
  functionError?: string;
  payload: unknown;
  rawPayload: string;
  logs: string;
  durationMs: number;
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
) {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const res = await client.send(new GetFunctionCommand({ FunctionName: functionName }));
  const cfg = res.Configuration;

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
    state: cfg?.State ?? 'Active',
    stateReason: cfg?.StateReason,
    ephemeralStorageMb: cfg?.EphemeralStorage?.Size ?? 512,
    envKeys: Object.keys(cfg?.Environment?.Variables ?? {}),
    tags: res.Tags ?? {},
  };
}

export async function invokeLambdaFunction(
  credentials: AwsCredentialsInput,
  functionName: string,
  payloadObj: unknown,
): Promise<LambdaInvokeResult> {
  const client = new LambdaClient(buildAwsClientConfig(credentials));
  const start = Date.now();

  const res = await client.send(
    new InvokeCommand({
      FunctionName: functionName,
      InvocationType: 'RequestResponse',
      LogType: 'Tail',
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
