import {
  AllocateAddressCommand,
  AssociateAddressCommand,
  AuthorizeSecurityGroupEgressCommand,
  AuthorizeSecurityGroupIngressCommand,
  DescribeAddressesCommand,
  DescribeImagesCommand,
  DescribeInstancesCommand,
  DescribeKeyPairsCommand,
  DescribeSecurityGroupsCommand,
  DisassociateAddressCommand,
  EC2Client,
  RebootInstancesCommand,
  ReleaseAddressCommand,
  RevokeSecurityGroupEgressCommand,
  RevokeSecurityGroupIngressCommand,
  RunInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  TerminateInstancesCommand,
  type _InstanceType,
  type IpPermission,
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
  architecture?: string;
  keyName?: string;
  securityGroups: Array<{ groupId: string; groupName: string }>;
  ebsVolumeIds: string[];
  launchTime?: string;
}

export interface SecurityGroupRuleItem {
  protocol: string;
  fromPort?: number;
  toPort?: number;
  cidrIp?: string;
  ipv6Cidr?: string;
  referencedGroupId?: string;
  description?: string;
}

export interface Ec2SecurityGroupSummary {
  groupId: string;
  groupName: string;
  vpcId?: string;
  description?: string;
  inboundRuleCount: number;
  outboundRuleCount: number;
  inboundRules: SecurityGroupRuleItem[];
  outboundRules: SecurityGroupRuleItem[];
}

export interface Ec2KeyPairSummary {
  keyPairId: string;
  keyName: string;
  keyType?: string;
}

export interface Ec2ElasticIpSummary {
  allocationId: string;
  publicIp: string;
  associationId?: string;
  instanceId?: string;
  networkInterfaceId?: string;
  privateIpAddress?: string;
  domain?: string;
  name?: string;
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
        architecture: inst.Architecture,
        keyName: inst.KeyName,
        securityGroups: (inst.SecurityGroups ?? []).map((sg) => ({
          groupId: sg.GroupId ?? '',
          groupName: sg.GroupName ?? '',
        })),
        ebsVolumeIds: (inst.BlockDeviceMappings ?? [])
          .map((b) => b.Ebs?.VolumeId ?? '')
          .filter(Boolean),
        launchTime: inst.LaunchTime ? inst.LaunchTime.toISOString() : undefined,
      });
    }
  }
  return instances;
}

export async function controlEc2Instance(
  credentials: AwsCredentialsInput,
  instanceId: string,
  action: 'start' | 'stop' | 'reboot' | 'terminate',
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
  if (action === 'terminate') {
    const res = await client.send(
      new TerminateInstancesCommand({ InstanceIds: [instanceId] }),
    );
    return {
      instanceId,
      state: res.TerminatingInstances?.[0]?.CurrentState?.Name ?? 'shutting-down',
    };
  }
  await client.send(new RebootInstancesCommand({ InstanceIds: [instanceId] }));
  return { instanceId, state: 'rebooting' };
}

function flattenIpPermissions(perms: IpPermission[] | undefined): SecurityGroupRuleItem[] {
  const rules: SecurityGroupRuleItem[] = [];
  for (const perm of perms ?? []) {
    const protocol = perm.IpProtocol ?? '-1';
    for (const r of perm.IpRanges ?? []) {
      rules.push({
        protocol,
        fromPort: perm.FromPort,
        toPort: perm.ToPort,
        cidrIp: r.CidrIp,
        description: r.Description,
      });
    }
    for (const r of perm.Ipv6Ranges ?? []) {
      rules.push({
        protocol,
        fromPort: perm.FromPort,
        toPort: perm.ToPort,
        ipv6Cidr: r.CidrIpv6,
        description: r.Description,
      });
    }
    for (const g of perm.UserIdGroupPairs ?? []) {
      rules.push({
        protocol,
        fromPort: perm.FromPort,
        toPort: perm.ToPort,
        referencedGroupId: g.GroupId,
        description: g.Description,
      });
    }
  }
  return rules;
}

export async function listEc2NetworkingMetadata(
  credentials: AwsCredentialsInput,
): Promise<{
  securityGroups: Ec2SecurityGroupSummary[];
  keyPairs: Ec2KeyPairSummary[];
  elasticIps: Ec2ElasticIpSummary[];
}> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  const [sgRes, kpRes, eipRes] = await Promise.all([
    client.send(new DescribeSecurityGroupsCommand({ MaxResults: 50 })).catch(() => ({
      SecurityGroups: [],
    })),
    client.send(new DescribeKeyPairsCommand({})).catch(() => ({
      KeyPairs: [],
    })),
    client.send(new DescribeAddressesCommand({})).catch(() => ({
      Addresses: [],
    })),
  ]);

  return {
    securityGroups: (sgRes.SecurityGroups ?? []).map((sg) => {
      const inboundRules = flattenIpPermissions(sg.IpPermissions);
      const outboundRules = flattenIpPermissions(sg.IpPermissionsEgress);
      return {
        groupId: sg.GroupId ?? '',
        groupName: sg.GroupName ?? '',
        vpcId: sg.VpcId,
        description: sg.Description,
        inboundRuleCount: inboundRules.length,
        outboundRuleCount: outboundRules.length,
        inboundRules,
        outboundRules,
      };
    }),
    keyPairs: (kpRes.KeyPairs ?? []).map((kp) => ({
      keyPairId: kp.KeyPairId ?? '',
      keyName: kp.KeyName ?? '',
      keyType: kp.KeyType,
    })),
    elasticIps: (eipRes.Addresses ?? []).map((addr) => {
      const nameTag = addr.Tags?.find((t) => t.Key === 'Name')?.Value;
      return {
        allocationId: addr.AllocationId ?? '',
        publicIp: addr.PublicIp ?? '',
        associationId: addr.AssociationId,
        instanceId: addr.InstanceId,
        networkInterfaceId: addr.NetworkInterfaceId,
        privateIpAddress: addr.PrivateIpAddress,
        domain: addr.Domain,
        name: nameTag,
      };
    }),
  };
}

export async function allocateElasticIp(
  credentials: AwsCredentialsInput,
  name?: string,
): Promise<Ec2ElasticIpSummary> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  const cleanName = name?.trim();
  const res = await client.send(
    new AllocateAddressCommand({
      Domain: 'vpc',
      ...(cleanName
        ? {
            TagSpecifications: [
              {
                ResourceType: 'elastic-ip',
                Tags: [{ Key: 'Name', Value: cleanName }],
              },
            ],
          }
        : {}),
    }),
  );

  return {
    allocationId: res.AllocationId ?? '',
    publicIp: res.PublicIp ?? '',
    domain: res.Domain ?? 'vpc',
    name: cleanName,
  };
}

export async function associateElasticIp(
  credentials: AwsCredentialsInput,
  params: { allocationId: string; instanceId: string },
): Promise<{ associationId: string }> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  const res = await client.send(
    new AssociateAddressCommand({
      AllocationId: params.allocationId,
      InstanceId: params.instanceId,
      AllowReassociation: true,
    }),
  );
  return { associationId: res.AssociationId ?? '' };
}

export async function disassociateElasticIp(
  credentials: AwsCredentialsInput,
  associationId: string,
): Promise<void> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  await client.send(
    new DisassociateAddressCommand({ AssociationId: associationId }),
  );
}

export async function releaseElasticIp(
  credentials: AwsCredentialsInput,
  allocationId: string,
): Promise<void> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  await client.send(
    new ReleaseAddressCommand({ AllocationId: allocationId }),
  );
}

export interface SecurityGroupRuleMutationInput {
  direction: 'inbound' | 'outbound';
  protocol: string;
  fromPort?: number;
  toPort?: number;
  cidrIp?: string;
  ipv6Cidr?: string;
  referencedGroupId?: string;
  description?: string;
}

function buildIpPermission(input: SecurityGroupRuleMutationInput): IpPermission {
  const isAllTraffic = input.protocol === '-1' || input.protocol.toLowerCase() === 'all';
  const ipProtocol = isAllTraffic ? '-1' : input.protocol.toLowerCase();

  const perm: IpPermission = {
    IpProtocol: ipProtocol,
  };

  if (!isAllTraffic) {
    if (ipProtocol === 'icmp' || ipProtocol === 'icmpv6') {
      perm.FromPort = input.fromPort ?? -1;
      perm.ToPort = input.toPort ?? -1;
    } else if (typeof input.fromPort === 'number') {
      perm.FromPort = input.fromPort;
      perm.ToPort = typeof input.toPort === 'number' ? input.toPort : input.fromPort;
    }
  }

  const desc = input.description?.trim() || undefined;
  if (input.cidrIp?.trim()) {
    perm.IpRanges = [{ CidrIp: input.cidrIp.trim(), ...(desc ? { Description: desc } : {}) }];
  } else if (input.ipv6Cidr?.trim()) {
    perm.Ipv6Ranges = [
      { CidrIpv6: input.ipv6Cidr.trim(), ...(desc ? { Description: desc } : {}) },
    ];
  } else if (input.referencedGroupId?.trim()) {
    perm.UserIdGroupPairs = [
      { GroupId: input.referencedGroupId.trim(), ...(desc ? { Description: desc } : {}) },
    ];
  } else {
    throw new Error('Specify a CIDR block (e.g. 0.0.0.0/0), IPv6 CIDR, or Security Group ID.');
  }

  return perm;
}

export async function authorizeSecurityGroupRule(
  credentials: AwsCredentialsInput,
  groupId: string,
  input: SecurityGroupRuleMutationInput,
): Promise<void> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  const permission = buildIpPermission(input);

  if (input.direction === 'inbound') {
    await client.send(
      new AuthorizeSecurityGroupIngressCommand({
        GroupId: groupId,
        IpPermissions: [permission],
      }),
    );
    return;
  }

  await client.send(
    new AuthorizeSecurityGroupEgressCommand({
      GroupId: groupId,
      IpPermissions: [permission],
    }),
  );
}

export async function revokeSecurityGroupRule(
  credentials: AwsCredentialsInput,
  groupId: string,
  input: SecurityGroupRuleMutationInput,
): Promise<void> {
  const client = new EC2Client(buildAwsClientConfig(credentials));
  // Description is omitted on revoke to ensure clean rule matching
  const permission = buildIpPermission({ ...input, description: undefined });

  if (input.direction === 'inbound') {
    await client.send(
      new RevokeSecurityGroupIngressCommand({
        GroupId: groupId,
        IpPermissions: [permission],
      }),
    );
    return;
  }

  await client.send(
    new RevokeSecurityGroupEgressCommand({
      GroupId: groupId,
      IpPermissions: [permission],
    }),
  );
}

export async function launchLabEc2Instance(
  credentials: AwsCredentialsInput,
  params: {
    name: string;
    instanceType: 't2.micro' | 't3.micro' | 't3.small';
    keyName?: string;
    securityGroupId?: string;
  },
) {
  const client = new EC2Client(buildAwsClientConfig(credentials));

  // Find latest Amazon Linux 2023 AMI in current region
  const imgRes = await client.send(
    new DescribeImagesCommand({
      Owners: ['amazon'],
      Filters: [
        { Name: 'name', Values: ['al2023-ami-2023*-x86_64'] },
        { Name: 'state', Values: ['available'] },
      ],
    }),
  );

  const sortedImages = (imgRes.Images ?? []).sort((a, b) =>
    (b.CreationDate ?? '').localeCompare(a.CreationDate ?? ''),
  );
  const amiId = sortedImages[0]?.ImageId;
  if (!amiId) {
    throw new Error(`Could not resolve Amazon Linux 2023 AMI in ${credentials.region}.`);
  }

  const runRes = await client.send(
    new RunInstancesCommand({
      ImageId: amiId,
      InstanceType: params.instanceType as _InstanceType,
      MinCount: 1,
      MaxCount: 1,
      ...(params.keyName ? { KeyName: params.keyName } : {}),
      ...(params.securityGroupId ? { SecurityGroupIds: [params.securityGroupId] } : {}),
      TagSpecifications: [
        {
          ResourceType: 'instance',
          Tags: [{ Key: 'Name', Value: params.name }],
        },
      ],
    }),
  );

  const inst = runRes.Instances?.[0];
  return {
    instanceId: inst?.InstanceId ?? '',
    state: inst?.State?.Name ?? 'pending',
    amiId,
  };
}
