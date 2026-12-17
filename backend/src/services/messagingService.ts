import {
  GetQueueAttributesCommand,
  ListQueuesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import { ListTopicsCommand, PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

export interface SqsQueueSummary {
  queueUrl: string;
  queueName: string;
  approximateMessages: number;
  approximateMessagesNotVisible: number;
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

export async function listSqsQueues(
  credentials: AwsCredentialsInput,
): Promise<SqsQueueSummary[]> {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  const res = await client.send(new ListQueuesCommand({ MaxResults: 50 }));
  const urls = res.QueueUrls ?? [];

  return Promise.all(
    urls.map(async (queueUrl) => {
      const queueName = queueUrl.split('/').pop() || queueUrl;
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
        };
      } catch {
        return {
          queueUrl,
          queueName,
          approximateMessages: 0,
          approximateMessagesNotVisible: 0,
        };
      }
    }),
  );
}

export async function sendSqsMessage(
  credentials: AwsCredentialsInput,
  queueUrl: string,
  messageBody: string,
) {
  const client = new SQSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: messageBody,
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
      VisibilityTimeout: 5,
    }),
  );

  return (res.Messages ?? []).map((m) => ({
    messageId: m.MessageId ?? '',
    body: m.Body ?? '',
    receiptHandle: m.ReceiptHandle,
  }));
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
