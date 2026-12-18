import {
  CloudWatchLogsClient,
  CreateLogGroupCommand,
  DeleteLogGroupCommand,
  DeleteRetentionPolicyCommand,
  DescribeLogGroupsCommand,
  DescribeLogStreamsCommand,
  FilterLogEventsCommand,
  GetLogEventsCommand,
  PutRetentionPolicyCommand,
} from '@aws-sdk/client-cloudwatch-logs';
import {
  IAMClient,
  ListAttachedUserPoliciesCommand,
  ListGroupsForUserCommand,
  ListRolesCommand,
  ListUsersCommand,
} from '@aws-sdk/client-iam';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCallerIdentity, AwsCredentialsInput } from '../types/aws.js';

export interface LogGroupSummary {
  logGroupName: string;
  storedBytes: number;
  retentionInDays?: number;
  creationTime?: string;
}

export interface LogStreamSummary {
  logStreamName: string;
  lastEventTimestamp?: string;
}

export interface LogEventEntry {
  timestamp: string;
  message: string;
  logStreamName?: string;
}

export interface IamUserItem {
  userName: string;
  arn: string;
  createDate?: string;
}

export interface IamRoleItem {
  roleName: string;
  arn: string;
  createDate?: string;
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

export async function createLogGroup(
  credentials: AwsCredentialsInput,
  logGroupName: string,
): Promise<void> {
  const client = new CloudWatchLogsClient(buildAwsClientConfig(credentials));
  await client.send(new CreateLogGroupCommand({ logGroupName }));
}

export async function deleteLogGroup(
  credentials: AwsCredentialsInput,
  logGroupName: string,
): Promise<void> {
  const client = new CloudWatchLogsClient(buildAwsClientConfig(credentials));
  await client.send(new DeleteLogGroupCommand({ logGroupName }));
}

export async function setLogGroupRetention(
  credentials: AwsCredentialsInput,
  logGroupName: string,
  retentionInDays: number | null,
): Promise<void> {
  const client = new CloudWatchLogsClient(buildAwsClientConfig(credentials));
  if (retentionInDays === null) {
    await client.send(new DeleteRetentionPolicyCommand({ logGroupName }));
    return;
  }
  await client.send(
    new PutRetentionPolicyCommand({
      logGroupName,
      retentionInDays,
    }),
  );
}

export async function getLatestLogEvents(
  credentials: AwsCredentialsInput,
  logGroupName: string,
  requestedStreamName?: string,
): Promise<{
  streamName?: string;
  streams: LogStreamSummary[];
  events: LogEventEntry[];
}> {
  const client = new CloudWatchLogsClient(buildAwsClientConfig(credentials));
  const streamsRes = await client.send(
    new DescribeLogStreamsCommand({
      logGroupName,
      orderBy: 'LastEventTime',
      descending: true,
      limit: 15,
    }),
  );

  const streams: LogStreamSummary[] = (streamsRes.logStreams ?? [])
    .filter((s) => Boolean(s.logStreamName))
    .map((s) => ({
      logStreamName: s.logStreamName as string,
      lastEventTimestamp: s.lastEventTimestamp
        ? new Date(s.lastEventTimestamp).toISOString()
        : undefined,
    }));

  const targetStream = requestedStreamName || streams[0]?.logStreamName;
  if (!targetStream) {
    return { streams: [], events: [] };
  }

  const eventsRes = await client.send(
    new GetLogEventsCommand({
      logGroupName,
      logStreamName: targetStream,
      limit: 100,
      startFromHead: false,
    }),
  );

  return {
    streamName: targetStream,
    streams,
    events: (eventsRes.events ?? []).map((e) => ({
      timestamp: e.timestamp ? new Date(e.timestamp).toISOString() : '',
      message: (e.message ?? '').trimEnd(),
      logStreamName: targetStream,
    })),
  };
}

export async function filterLogEvents(
  credentials: AwsCredentialsInput,
  logGroupName: string,
  filterPattern: string,
): Promise<{ events: LogEventEntry[] }> {
  const client = new CloudWatchLogsClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new FilterLogEventsCommand({
      logGroupName,
      filterPattern: filterPattern || undefined,
      limit: 100,
    }),
  );

  return {
    events: (res.events ?? []).map((e) => ({
      timestamp: e.timestamp ? new Date(e.timestamp).toISOString() : '',
      message: (e.message ?? '').trimEnd(),
      logStreamName: e.logStreamName,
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
  let users: IamUserItem[] = [];
  let roles: IamRoleItem[] = [];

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
    const usersRes = await client.send(new ListUsersCommand({ MaxItems: 50 }));
    users = (usersRes.Users ?? []).map((u) => ({
      userName: u.UserName ?? '',
      arn: u.Arn ?? '',
      createDate: u.CreateDate?.toISOString(),
    }));
  } catch {
    // Optional IAM read permission
  }

  try {
    const rolesRes = await client.send(new ListRolesCommand({ MaxItems: 50 }));
    rolesCount = rolesRes.Roles?.length ?? 0;
    roles = (rolesRes.Roles ?? []).map((r) => ({
      roleName: r.RoleName ?? '',
      arn: r.Arn ?? '',
      createDate: r.CreateDate?.toISOString(),
    }));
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
    users,
    roles,
  };
}
