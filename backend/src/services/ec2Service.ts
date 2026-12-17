import {
  DescribeInstancesCommand,
  EC2Client,
  RebootInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
} from '@aws-sdk/client-ec2';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

export interface Ec2InstanceSummary {
  instanceId: string;
  name: string;
  instanceType: string;
  state: string;
  publicIpAddress?: string;
  privateIpAddress?: string;
  availabilityZone?: string;
  vpcId?: string;
  subnetId?: string;
  platform: string;
  launchTime?: string;
}

export async function listEc2Instances(
  credentials: AwsCredentialsInput,
): Promise<Ec2InstanceSummary[]> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  const res = await client.send(new DescribeInstancesCommand({ MaxResults: 50 }));

  const instances: Ec2InstanceSummary[] = [];
  for (const reservation of res.Reservations ?? []) {
    for (const inst of reservation.Instances ?? []) {
      const nameTag = inst.Tags?.find((t) => t.Key === 'Name')?.Value;
      instances.push({
        instanceId: inst.InstanceId ?? 'unknown',
        name: nameTag || inst.InstanceId || 'Unnamed Instance',
        instanceType: inst.InstanceType ?? '-',
        state: inst.State?.Name ?? 'unknown',
        publicIpAddress: inst.PublicIpAddress,
        privateIpAddress: inst.PrivateIpAddress,
        availabilityZone: inst.Placement?.AvailabilityZone,
        vpcId: inst.VpcId,
        subnetId: inst.SubnetId,
        platform: inst.PlatformDetails ?? inst.Platform ?? 'Linux/UNIX',
        launchTime: inst.LaunchTime ? inst.LaunchTime.toISOString() : undefined,
      });
    }
  }
  return instances;
}

export async function controlEc2Instance(
  credentials: AwsCredentialsInput,
  instanceId: string,
  action: 'start' | 'stop' | 'reboot',
) {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  if (action === 'start') {
    const res = await client.send(new StartInstancesCommand({ InstanceIds: [instanceId] }));
    return {
      instanceId,
      state: res.StartingInstances?.[0]?.CurrentState?.Name ?? 'pending',
    };
  }
  if (action === 'stop') {
    const res = await client.send(new StopInstancesCommand({ InstanceIds: [instanceId] }));
    return {
      instanceId,
      state: res.StoppingInstances?.[0]?.CurrentState?.Name ?? 'stopping',
    };
  }
  await client.send(new RebootInstancesCommand({ InstanceIds: [instanceId] }));
  return { instanceId, state: 'rebooting' };
}
