import {
  CloudWatchLogsClient,
  DescribeLogGroupsCommand,
  DescribeLogStreamsCommand,
  GetLogEventsCommand,
} from '@aws-sdk/client-cloudwatch-logs';
import {
  IAMClient,
  ListAttachedUserPoliciesCommand,
  ListGroupsForUserCommand,
  ListRolesCommand,
} from '@aws-sdk/client-iam';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCallerIdentity, AwsCredentialsInput } from '../types/aws.js';

export interface LogGroupSummary {
  logGroupName: string;
  storedBytes: number;
  retentionInDays?: number;
  creationTime?: string;
}

export interface LogEventEntry {
  timestamp: string;
  message: string;
}

export async function listLogGroups(
  credentials: AwsCredentialsInput,
  prefix?: string,
): Promise<LogGroupSummary[]> {
  const client = new CloudWatchLogsClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new DescribeLogGroupsCommand({
      logGroupNamePrefix: prefix || undefined,
      limit: 50,
    }),
  );

  return (res.logGroups ?? []).map((g) => ({
    logGroupName: g.logGroupName ?? 'unknown',
    storedBytes: g.storedBytes ?? 0,
    retentionInDays: g.retentionInDays,
    creationTime: g.creationTime ? new Date(g.creationTime).toISOString() : undefined,
  }));
}

export async function getLatestLogEvents(
  credentials: AwsCredentialsInput,
  logGroupName: string,
): Promise<{ streamName?: string; events: LogEventEntry[] }> {
  const client = new CloudWatchLogsClient(buildAwsClientConfig(credentials));
  const streamsRes = await client.send(
    new DescribeLogStreamsCommand({
      logGroupName,
      orderBy: 'LastEventTime',
      descending: true,
      limit: 1,
    }),
  );

  const latestStream = streamsRes.logStreams?.[0]?.logStreamName;
  if (!latestStream) {
    return { events: [] };
  }

  const eventsRes = await client.send(
    new GetLogEventsCommand({
      logGroupName,
      logStreamName: latestStream,
      limit: 100,
      startFromHead: false,
    }),
  );

  return {
    streamName: latestStream,
    events: (eventsRes.events ?? []).map((e) => ({
      timestamp: e.timestamp ? new Date(e.timestamp).toISOString() : '',
      message: (e.message ?? '').trimEnd(),
    })),
  };
}

export async function getIamSummary(
  credentials: AwsCredentialsInput,
  identity: AwsCallerIdentity,
) {
  const client = new IAMClient(buildAwsClientConfig(credentials));
  const isUser = identity.arn.includes(':user/');
  const userName = isUser
    ? identity.arn.split(':user/').pop()?.split('/').pop()
    : undefined;

  let attachedPolicies: Array<{ policyName: string; policyArn: string }> = [];
  let groups: Array<{ groupName: string; arn: string }> = [];
  let rolesCount = 0;

  if (userName) {
    try {
      const polRes = await client.send(
        new ListAttachedUserPoliciesCommand({ UserName: userName }),
      );
      attachedPolicies = (polRes.AttachedPolicies ?? []).map((p) => ({
        policyName: p.PolicyName ?? '',
        policyArn: p.PolicyArn ?? '',
      }));
    } catch {
      // Optional IAM read permission
    }

    try {
      const grpRes = await client.send(
        new ListGroupsForUserCommand({ UserName: userName }),
      );
      groups = (grpRes.Groups ?? []).map((g) => ({
        groupName: g.GroupName ?? '',
        arn: g.Arn ?? '',
      }));
    } catch {
      // Optional IAM read permission
    }
  }

  try {
    const rolesRes = await client.send(new ListRolesCommand({ MaxItems: 50 }));
    rolesCount = rolesRes.Roles?.length ?? 0;
  } catch {
    // Optional IAM read permission
  }

  return {
    identity,
    principalType: isUser ? 'IAM User' : 'Assumed Role / Root',
    userName,
    attachedPolicies,
    groups,
    rolesCount,
  };
}
