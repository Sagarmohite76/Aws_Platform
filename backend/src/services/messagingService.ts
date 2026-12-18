import {
  CreateQueueCommand,
  DeleteMessageCommand,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  ListQueuesCommand,
  PurgeQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import {
  CreateTopicCommand,
  DeleteTopicCommand,
  ListSubscriptionsByTopicCommand,
  ListTopicsCommand,
  PublishCommand,
  SNSClient,
  SubscribeCommand,
} from '@aws-sdk/client-sns';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

export interface SqsQueueSummary {
  queueUrl: string;
  queueName: string;
  approximateMessages: number;
  approximateMessagesNotVisible: number;
  fifoQueue: boolean;
}

export interface SqsMessageItem {
  messageId: string;
  body: string;
  receiptHandle?: string;
}

export interface SnsTopicSummary {
  topicArn: string;
  topicName: string;
}

export interface SnsSubscriptionSummary {
  subscriptionArn: string;
  protocol: string;
  endpoint: string;
  owner: string;
}

export async function listSqsQueues(
  credentials: AwsCredentialsInput,
): Promise<SqsQueueSummary[]> {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  const res = await client.send(new ListQueuesCommand({ MaxResults: 50 }));
  const urls = res.QueueUrls ?? [];

  return Promise.all(
    urls.map(async (queueUrl) => {
      const queueName = queueUrl.split('/').pop() || queueUrl;
      const fifoQueue = queueName.endsWith('.fifo');
      try {
        const attrs = await client.send(
          new GetQueueAttributesCommand({
            QueueUrl: queueUrl,
            AttributeNames: [
              'ApproximateNumberOfMessages',
              'ApproximateNumberOfMessagesNotVisible',
            ],
          }),
        );
        return {
          queueUrl,
          queueName,
          approximateMessages: Number(
            attrs.Attributes?.ApproximateNumberOfMessages ?? 0,
          ),
          approximateMessagesNotVisible: Number(
            attrs.Attributes?.ApproximateNumberOfMessagesNotVisible ?? 0,
          ),
          fifoQueue,
        };
      } catch {
        return {
          queueUrl,
          queueName,
          approximateMessages: 0,
          approximateMessagesNotVisible: 0,
          fifoQueue,
        };
      }
    }),
  );
}

export async function createSqsQueue(
  credentials: AwsCredentialsInput,
  queueName: string,
  fifo = false,
): Promise<{ queueUrl: string; queueName: string }> {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  const normalizedName =
    fifo && !queueName.endsWith('.fifo') ? `${queueName}.fifo` : queueName;

  const res = await client.send(
    new CreateQueueCommand({
      QueueName: normalizedName,
      Attributes: fifo
        ? { FifoQueue: 'true', ContentBasedDeduplication: 'true' }
        : undefined,
    }),
  );
  return {
    queueUrl: res.QueueUrl ?? '',
    queueName: normalizedName,
  };
}

export async function deleteSqsQueue(
  credentials: AwsCredentialsInput,
  queueUrl: string,
): Promise<void> {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  await client.send(new DeleteQueueCommand({ QueueUrl: queueUrl }));
}

export async function purgeSqsQueue(
  credentials: AwsCredentialsInput,
  queueUrl: string,
): Promise<void> {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  await client.send(new PurgeQueueCommand({ QueueUrl: queueUrl }));
}

export async function sendSqsMessage(
  credentials: AwsCredentialsInput,
  queueUrl: string,
  messageBody: string,
) {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  const isFifo = queueUrl.endsWith('.fifo');
  const res = await client.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: messageBody,
      ...(isFifo ? { MessageGroupId: 'default' } : {}),
    }),
  );
  return { messageId: res.MessageId ?? '' };
}

export async function receiveSqsMessages(
  credentials: AwsCredentialsInput,
  queueUrl: string,
): Promise<SqsMessageItem[]> {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new ReceiveMessageCommand({
      QueueUrl: queueUrl,
      MaxNumberOfMessages: 10,
      WaitTimeSeconds: 1,
      VisibilityTimeout: 10,
    }),
  );

  return (res.Messages ?? []).map((m) => ({
    messageId: m.MessageId ?? '',
    body: m.Body ?? '',
    receiptHandle: m.ReceiptHandle,
  }));
}

export async function deleteSqsMessage(
  credentials: AwsCredentialsInput,
  queueUrl: string,
  receiptHandle: string,
): Promise<void> {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  await client.send(
    new DeleteMessageCommand({
      QueueUrl: queueUrl,
      ReceiptHandle: receiptHandle,
    }),
  );
}

export async function listSnsTopics(
  credentials: AwsCredentialsInput,
): Promise<SnsTopicSummary[]> {
  const client = new SNSClient(buildAwsClientConfig(credentials));
  const res = await client.send(new ListTopicsCommand({}));
  return (res.Topics ?? [])
    .filter((t) => Boolean(t.TopicArn))
    .map((t) => {
      const topicArn = t.TopicArn as string;
      return {
        topicArn,
        topicName: topicArn.split(':').pop() || topicArn,
      };
    });
}

export async function createSnsTopic(
  credentials: AwsCredentialsInput,
  name: string,
): Promise<SnsTopicSummary> {
  const client = new SNSClient(buildAwsClientConfig(credentials));
  const res = await client.send(new CreateTopicCommand({ Name: name }));
  const topicArn = res.TopicArn ?? '';
  return {
    topicArn,
    topicName: topicArn.split(':').pop() || name,
  };
}

export async function deleteSnsTopic(
  credentials: AwsCredentialsInput,
  topicArn: string,
): Promise<void> {
  const client = new SNSClient(buildAwsClientConfig(credentials));
  await client.send(new DeleteTopicCommand({ TopicArn: topicArn }));
}

export async function listSnsSubscriptions(
  credentials: AwsCredentialsInput,
  topicArn: string,
): Promise<SnsSubscriptionSummary[]> {
  const client = new SNSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new ListSubscriptionsByTopicCommand({ TopicArn: topicArn }),
  );
  return (res.Subscriptions ?? []).map((sub) => ({
    subscriptionArn: sub.SubscriptionArn ?? 'PendingConfirmation',
    protocol: sub.Protocol ?? '',
    endpoint: sub.Endpoint ?? '',
    owner: sub.Owner ?? '',
  }));
}

export async function subscribeSnsTopic(
  credentials: AwsCredentialsInput,
  topicArn: string,
  protocol: string,
  endpoint: string,
): Promise<{ subscriptionArn: string }> {
  const client = new SNSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new SubscribeCommand({
      TopicArn: topicArn,
      Protocol: protocol,
      Endpoint: endpoint,
      ReturnSubscriptionArn: true,
    }),
  );
  return {
    subscriptionArn: res.SubscriptionArn ?? 'pending confirmation',
  };
}

export async function publishSnsMessage(
  credentials: AwsCredentialsInput,
  topicArn: string,
  subject: string | undefined,
  message: string,
) {
  const client = new SNSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new PublishCommand({
      TopicArn: topicArn,
      Subject: subject || undefined,
      Message: message,
    }),
  );
  return { messageId: res.MessageId ?? '' };
}
