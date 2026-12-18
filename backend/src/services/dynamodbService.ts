import {
  CreateTableCommand,
  DeleteItemCommand,
  DeleteTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
  ListTablesCommand,
  PutItemCommand,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

export interface DynamoTableSummary {
  tableName: string;
  tableArn?: string;
  status: string;
  itemCount: number;
  tableSizeBytes: number;
  billingMode: string;
  gsiCount: number;
  streamEnabled: boolean;
  keySchema: Array<{ attributeName: string; keyType: string }>;
  attributeDefinitions: Array<{ attributeName: string; attributeType: string }>;
}

export async function listDynamoTables(
  credentials: AwsCredentialsInput,
): Promise<DynamoTableSummary[]> {
  const client = new DynamoDBClient(buildAwsClientConfig(credentials));
  const listRes = await client.send(new ListTablesCommand({ Limit: 50 }));
  const names = listRes.TableNames ?? [];

  const details = await Promise.all(
    names.map(async (name) => {
      try {
        const desc = await client.send(new DescribeTableCommand({ TableName: name }));
        const t = desc.Table;
        return {
          tableName: t?.TableName ?? name,
          tableArn: t?.TableArn,
          status: t?.TableStatus ?? 'ACTIVE',
          itemCount: t?.ItemCount ?? 0,
          tableSizeBytes: t?.TableSizeBytes ?? 0,
          billingMode: t?.BillingModeSummary?.BillingMode ?? 'PROVISIONED',
          gsiCount: t?.GlobalSecondaryIndexes?.length ?? 0,
          streamEnabled: Boolean(t?.StreamSpecification?.StreamEnabled),
          keySchema: (t?.KeySchema ?? []).map((k) => ({
            attributeName: k.AttributeName ?? '',
            keyType: k.KeyType ?? '',
          })),
          attributeDefinitions: (t?.AttributeDefinitions ?? []).map((a) => ({
            attributeName: a.AttributeName ?? '',
            attributeType: a.AttributeType ?? '',
          })),
        };
      } catch {
        return {
          tableName: name,
          status: 'UNKNOWN',
          itemCount: 0,
          tableSizeBytes: 0,
          billingMode: 'UNKNOWN',
          gsiCount: 0,
          streamEnabled: false,
          keySchema: [],
          attributeDefinitions: [],
        };
      }
    }),
  );

  return details;
}

export async function scanDynamoTable(
  credentials: AwsCredentialsInput,
  tableName: string,
  limit = 50,
): Promise<Record<string, unknown>[]> {
  const client = new DynamoDBClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new ScanCommand({
      TableName: tableName,
      Limit: limit,
    }),
  );
  return (res.Items ?? []).map((item) => unmarshall(item));
}

export async function queryDynamoTable(
  credentials: AwsCredentialsInput,
  tableName: string,
  params: {
    partitionKeyName: string;
    partitionKeyValue: string | number;
    sortKeyName?: string;
    sortKeyValue?: string | number;
  },
): Promise<Record<string, unknown>[]> {
  const client = new DynamoDBClient(buildAwsClientConfig(credentials));
  const exprNames: Record<string, string> = { '#pk': params.partitionKeyName };
  const exprValuesRaw: Record<string, unknown> = { ':pk': params.partitionKeyValue };
  let keyCondition = '#pk = :pk';

  if (params.sortKeyName && params.sortKeyValue !== undefined && params.sortKeyValue !== '') {
    exprNames['#sk'] = params.sortKeyName;
    exprValuesRaw[':sk'] = params.sortKeyValue;
    keyCondition += ' AND #sk = :sk';
  }

  const res = await client.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: keyCondition,
      ExpressionAttributeNames: exprNames,
      ExpressionAttributeValues: marshall(exprValuesRaw),
      Limit: 50,
    }),
  );

  return (res.Items ?? []).map((item) => unmarshall(item));
}

export async function putDynamoItem(
  credentials: AwsCredentialsInput,
  tableName: string,
  item: Record<string, unknown>,
): Promise<void> {
  const client = new DynamoDBClient(buildAwsClientConfig(credentials));
  await client.send(
    new PutItemCommand({
      TableName: tableName,
      Item: marshall(item, { removeUndefinedValues: true }),
    }),
  );
}

export async function deleteDynamoItem(
  credentials: AwsCredentialsInput,
  tableName: string,
  key: Record<string, unknown>,
): Promise<void> {
  const client = new DynamoDBClient(buildAwsClientConfig(credentials));
  await client.send(
    new DeleteItemCommand({
      TableName: tableName,
      Key: marshall(key, { removeUndefinedValues: true }),
    }),
  );
}

export async function createDynamoLabTable(
  credentials: AwsCredentialsInput,
  params: {
    tableName: string;
    partitionKey: string;
    partitionKeyType: 'S' | 'N';
    sortKey?: string;
    sortKeyType?: 'S' | 'N';
  },
) {
  const client = new DynamoDBClient(buildAwsClientConfig(credentials));
  const keySchema: Array<{ AttributeName: string; KeyType: 'HASH' | 'RANGE' }> = [
    { AttributeName: params.partitionKey, KeyType: 'HASH' },
  ];
  const attributeDefinitions: Array<{ AttributeName: string; AttributeType: 'S' | 'N' }> = [
    { AttributeName: params.partitionKey, AttributeType: params.partitionKeyType },
  ];

  if (params.sortKey) {
    keySchema.push({ AttributeName: params.sortKey, KeyType: 'RANGE' });
    attributeDefinitions.push({
      AttributeName: params.sortKey,
      AttributeType: params.sortKeyType ?? 'S',
    });
  }

  const res = await client.send(
    new CreateTableCommand({
      TableName: params.tableName,
      KeySchema: keySchema,
      AttributeDefinitions: attributeDefinitions,
      BillingMode: 'PAY_PER_REQUEST',
    }),
  );

  return {
    tableName: res.TableDescription?.TableName ?? params.tableName,
    status: res.TableDescription?.TableStatus ?? 'CREATING',
  };
}

export async function deleteDynamoTable(
  credentials: AwsCredentialsInput,
  tableName: string,
): Promise<void> {
  const client = new DynamoDBClient(buildAwsClientConfig(credentials));
  await client.send(new DeleteTableCommand({ TableName: tableName }));
}
