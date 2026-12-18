import {
  BatchDeleteImageCommand,
  CreateRepositoryCommand,
  DeleteRepositoryCommand,
  DescribeImageScanFindingsCommand,
  DescribeImagesCommand,
  DescribeRepositoriesCommand,
  ECRClient,
  PutImageScanningConfigurationCommand,
  PutImageTagMutabilityCommand,
} from '@aws-sdk/client-ecr';
import { DescribeSubnetsCommand, EC2Client } from '@aws-sdk/client-ec2';
import { IAMClient, ListRolesCommand } from '@aws-sdk/client-iam';
import {
  CreateAddonCommand,
  CreateClusterCommand,
  CreateNodegroupCommand,
  DeleteAddonCommand,
  DeleteClusterCommand,
  DeleteNodegroupCommand,
  DescribeClusterCommand,
  DescribeNodegroupCommand,
  EKSClient,
  ListAddonsCommand,
  ListClustersCommand,
  ListFargateProfilesCommand,
  ListNodegroupsCommand,
  UpdateClusterConfigCommand,
  UpdateClusterVersionCommand,
  UpdateNodegroupConfigCommand,
  type CapacityTypes,
} from '@aws-sdk/client-eks';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

// ---- Amazon ECR ----
export interface EcrRepositorySummary {
  repositoryName: string;
  repositoryArn: string;
  repositoryUri: string;
  imageTagMutability: string;
  scanOnPush: boolean;
  createdAt?: string;
}

export interface EcrImageSummary {
  imageDigest: string;
  imageTags: string[];
  imageSizeInBytes: number;
  imagePushedAt?: string;
}

export interface EcrScanSummary {
  status: string;
  description?: string;
  findingSeverityCounts: Record<string, number>;
}

export async function listEcrRepositories(
  credentials: AwsCredentialsInput,
): Promise<EcrRepositorySummary[]> {
  const client = new ECRClient(buildAwsClientConfig(credentials));
  const res = await client.send(new DescribeRepositoriesCommand({ maxResults: 50 }));

  return (res.repositories ?? []).map((repo) => ({
    repositoryName: repo.repositoryName ?? 'unknown',
    repositoryArn: repo.repositoryArn ?? '',
    repositoryUri: repo.repositoryUri ?? '',
    imageTagMutability: repo.imageTagMutability ?? 'MUTABLE',
    scanOnPush: Boolean(repo.imageScanningConfiguration?.scanOnPush),
    createdAt: repo.createdAt ? repo.createdAt.toISOString() : undefined,
  }));
}

export async function createEcrRepository(
  credentials: AwsCredentialsInput,
  repositoryName: string,
  scanOnPush: boolean,
): Promise<EcrRepositorySummary> {
  const client = new ECRClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new CreateRepositoryCommand({
      repositoryName,
      imageScanningConfiguration: { scanOnPush },
    }),
  );
  const repo = res.repository;
  return {
    repositoryName: repo?.repositoryName ?? repositoryName,
    repositoryArn: repo?.repositoryArn ?? '',
    repositoryUri: repo?.repositoryUri ?? '',
    imageTagMutability: repo?.imageTagMutability ?? 'MUTABLE',
    scanOnPush: Boolean(repo?.imageScanningConfiguration?.scanOnPush),
    createdAt: repo?.createdAt ? repo?.createdAt.toISOString() : undefined,
  };
}

export async function updateEcrRepositorySettings(
  credentials: AwsCredentialsInput,
  repositoryName: string,
  params: {
    scanOnPush?: boolean;
    imageTagMutability?: 'MUTABLE' | 'IMMUTABLE';
  },
) {
  const client = new ECRClient(buildAwsClientConfig(credentials));
  if (params.scanOnPush !== undefined) {
    await client.send(
      new PutImageScanningConfigurationCommand({
        repositoryName,
        imageScanningConfiguration: { scanOnPush: params.scanOnPush },
      }),
    );
  }
  if (params.imageTagMutability !== undefined) {
    await client.send(
      new PutImageTagMutabilityCommand({
        repositoryName,
        imageTagMutability: params.imageTagMutability,
      }),
    );
  }
  return { repositoryName, updated: true };
}

export async function deleteEcrRepository(
  credentials: AwsCredentialsInput,
  repositoryName: string,
  force = false,
): Promise<void> {
  const client = new ECRClient(buildAwsClientConfig(credentials));
  await client.send(
    new DeleteRepositoryCommand({
      repositoryName,
      force,
    }),
  );
}

export async function listEcrImages(
  credentials: AwsCredentialsInput,
  repositoryName: string,
): Promise<EcrImageSummary[]> {
  const client = new ECRClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new DescribeImagesCommand({
      repositoryName,
      maxResults: 50,
    }),
  );

  return (res.imageDetails ?? [])
    .map((img) => ({
      imageDigest: img.imageDigest ?? '',
      imageTags: img.imageTags ?? ['<untagged>'],
      imageSizeInBytes: img.imageSizeInBytes ?? 0,
      imagePushedAt: img.imagePushedAt ? img.imagePushedAt.toISOString() : undefined,
    }))
    .sort((a, b) => {
      const tA = a.imagePushedAt ? new Date(a.imagePushedAt).getTime() : 0;
      const tB = b.imagePushedAt ? new Date(b.imagePushedAt).getTime() : 0;
      return tB - tA;
    });
}

export async function deleteEcrImage(
  credentials: AwsCredentialsInput,
  repositoryName: string,
  imageDigest: string,
): Promise<void> {
  const client = new ECRClient(buildAwsClientConfig(credentials));
  await client.send(
    new BatchDeleteImageCommand({
      repositoryName,
      imageIds: [{ imageDigest }],
    }),
  );
}

export async function getEcrImageScanFindings(
  credentials: AwsCredentialsInput,
  repositoryName: string,
  imageDigest: string,
): Promise<EcrScanSummary> {
  const client = new ECRClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new DescribeImageScanFindingsCommand({
      repositoryName,
      imageId: { imageDigest },
      maxResults: 25,
    }),
  );
  return {
    status: res.imageScanStatus?.status ?? 'UNKNOWN',
    description: res.imageScanStatus?.description,
    findingSeverityCounts: res.imageScanFindings?.findingSeverityCounts ?? {},
  };
}

// ---- Amazon EKS ----
export interface EksNodegroupSummary {
  nodegroupName: string;
  status: string;
  instanceTypes: string[];
  amiType?: string;
  capacityType?: string;
  desiredSize: number;
  minSize: number;
  maxSize: number;
}

export interface EksClusterSummary {
  name: string;
  arn: string;
  status: string;
  version: string;
  platformVersion?: string;
  endpoint?: string;
  vpcId?: string;
  roleArn?: string;
  subnetIds: string[];
  securityGroupIds: string[];
  endpointPublicAccess: boolean;
  endpointPrivateAccess: boolean;
  loggingTypes: string[];
  createdAt?: string;
  addons: string[];
  fargateProfiles: string[];
  nodegroups: EksNodegroupSummary[];
}

export interface EksCreationMetadata {
  roles: Array<{ roleName: string; arn: string }>;
  subnets: Array<{ subnetId: string; vpcId: string; availabilityZone: string; cidrBlock: string }>;
}

export async function listEksClusters(
  credentials: AwsCredentialsInput,
): Promise<EksClusterSummary[]> {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  const listRes = await client.send(new ListClustersCommand({ maxResults: 25 }));
  const names = listRes.clusters ?? [];

  const clusters = await Promise.all(
    names.map(async (name) => {
      try {
        const desc = await client.send(new DescribeClusterCommand({ name }));
        const c = desc.cluster;
        const [ngListRes, addonsRes, fargateRes] = await Promise.all([
          client
            .send(new ListNodegroupsCommand({ clusterName: name, maxResults: 20 }))
            .catch(() => ({ nodegroups: [] as string[] })),
          client
            .send(new ListAddonsCommand({ clusterName: name, maxResults: 20 }))
            .catch(() => ({ addons: [] as string[] })),
          client
            .send(new ListFargateProfilesCommand({ clusterName: name, maxResults: 20 }))
            .catch(() => ({ fargateProfileNames: [] as string[] })),
        ]);

        const nodegroups = await Promise.all(
          (ngListRes.nodegroups ?? []).map(async (ngName) => {
            try {
              const ngDesc = await client.send(
                new DescribeNodegroupCommand({
                  clusterName: name,
                  nodegroupName: ngName,
                }),
              );
              const ng = ngDesc.nodegroup;
              return {
                nodegroupName: ng?.nodegroupName ?? ngName,
                status: ng?.status ?? 'UNKNOWN',
                instanceTypes: ng?.instanceTypes ?? [],
                amiType: ng?.amiType,
                capacityType: ng?.capacityType,
                desiredSize: ng?.scalingConfig?.desiredSize ?? 0,
                minSize: ng?.scalingConfig?.minSize ?? 0,
                maxSize: ng?.scalingConfig?.maxSize ?? 0,
              };
            } catch {
              return {
                nodegroupName: ngName,
                status: 'UNKNOWN',
                instanceTypes: [],
                desiredSize: 0,
                minSize: 0,
                maxSize: 0,
              };
            }
          }),
        );

        return {
          name: c?.name ?? name,
          arn: c?.arn ?? '',
          status: c?.status ?? 'UNKNOWN',
          version: c?.version ?? '-',
          platformVersion: c?.platformVersion,
          endpoint: c?.endpoint,
          vpcId: c?.resourcesVpcConfig?.vpcId,
          roleArn: c?.roleArn,
          subnetIds: c?.resourcesVpcConfig?.subnetIds ?? [],
          securityGroupIds: c?.resourcesVpcConfig?.securityGroupIds ?? [],
          endpointPublicAccess: c?.resourcesVpcConfig?.endpointPublicAccess ?? true,
          endpointPrivateAccess: c?.resourcesVpcConfig?.endpointPrivateAccess ?? false,
          loggingTypes:
            c?.logging?.clusterLogging
              ?.filter((l) => l.enabled)
              .flatMap((l) => l.types ?? []) ?? [],
          createdAt: c?.createdAt ? c.createdAt.toISOString() : undefined,
          addons: addonsRes.addons ?? [],
          fargateProfiles: fargateRes.fargateProfileNames ?? [],
          nodegroups,
        };
      } catch {
        return {
          name,
          arn: '',
          status: 'UNKNOWN',
          version: '-',
          subnetIds: [],
          securityGroupIds: [],
          endpointPublicAccess: true,
          endpointPrivateAccess: false,
          loggingTypes: [],
          addons: [],
          fargateProfiles: [],
          nodegroups: [],
        };
      }
    }),
  );

  return clusters;
}

export async function scaleEksNodegroup(
  credentials: AwsCredentialsInput,
  params: {
    clusterName: string;
    nodegroupName: string;
    minSize: number;
    desiredSize: number;
    maxSize: number;
  },
) {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new UpdateNodegroupConfigCommand({
      clusterName: params.clusterName,
      nodegroupName: params.nodegroupName,
      scalingConfig: {
        minSize: params.minSize,
        desiredSize: params.desiredSize,
        maxSize: params.maxSize,
      },
    }),
  );
  return {
    updateId: res.update?.id ?? '',
    status: res.update?.status ?? 'InProgress',
  };
}

export async function getEksCreationMetadata(
  credentials: AwsCredentialsInput,
): Promise<EksCreationMetadata> {
  const config = buildAwsClientConfig(credentials);
  const iam = new IAMClient(config);
  const ec2 = new EC2Client(config);

  const [rolesRes, subnetsRes] = await Promise.all([
    iam.send(new ListRolesCommand({ MaxItems: 100 })).catch(() => ({ Roles: [] })),
    ec2.send(new DescribeSubnetsCommand({ MaxResults: 100 })).catch(() => ({ Subnets: [] })),
  ]);

  return {
    roles: (rolesRes.Roles ?? []).map((r) => ({
      roleName: r.RoleName ?? '',
      arn: r.Arn ?? '',
    })),
    subnets: (subnetsRes.Subnets ?? []).map((s) => ({
      subnetId: s.SubnetId ?? '',
      vpcId: s.VpcId ?? '',
      availabilityZone: s.AvailabilityZone ?? '',
      cidrBlock: s.CidrBlock ?? '',
    })),
  };
}

export async function createEksCluster(
  credentials: AwsCredentialsInput,
  params: {
    name: string;
    version: string;
    roleArn: string;
    subnetIds: string[];
    endpointPublicAccess: boolean;
    endpointPrivateAccess: boolean;
  },
) {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new CreateClusterCommand({
      name: params.name,
      version: params.version,
      roleArn: params.roleArn,
      resourcesVpcConfig: {
        subnetIds: params.subnetIds,
        endpointPublicAccess: params.endpointPublicAccess,
        endpointPrivateAccess: params.endpointPrivateAccess,
      },
    }),
  );
  return {
    name: res.cluster?.name ?? params.name,
    status: res.cluster?.status ?? 'CREATING',
  };
}

export async function deleteEksCluster(
  credentials: AwsCredentialsInput,
  clusterName: string,
): Promise<{ status: string }> {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  const res = await client.send(new DeleteClusterCommand({ name: clusterName }));
  return { status: res.cluster?.status ?? 'DELETING' };
}

export async function updateEksClusterConfig(
  credentials: AwsCredentialsInput,
  params: {
    name: string;
    version?: string;
    endpointPublicAccess?: boolean;
    endpointPrivateAccess?: boolean;
    enableControlPlaneLogging?: boolean;
  },
) {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  if (params.version) {
    const verRes = await client.send(
      new UpdateClusterVersionCommand({
        name: params.name,
        version: params.version,
      }),
    );
    return { updateId: verRes.update?.id ?? '', status: verRes.update?.status ?? 'InProgress' };
  }

  const res = await client.send(
    new UpdateClusterConfigCommand({
      name: params.name,
      ...(typeof params.endpointPublicAccess === 'boolean' ||
      typeof params.endpointPrivateAccess === 'boolean'
        ? {
            resourcesVpcConfig: {
              endpointPublicAccess: params.endpointPublicAccess,
              endpointPrivateAccess: params.endpointPrivateAccess,
            },
          }
        : {}),
      ...(typeof params.enableControlPlaneLogging === 'boolean'
        ? {
            logging: {
              clusterLogging: [
                {
                  types: ['api', 'audit', 'authenticator'],
                  enabled: params.enableControlPlaneLogging,
                },
              ],
            },
          }
        : {}),
    }),
  );
  return { updateId: res.update?.id ?? '', status: res.update?.status ?? 'InProgress' };
}

export async function createEksNodegroup(
  credentials: AwsCredentialsInput,
  params: {
    clusterName: string;
    nodegroupName: string;
    nodeRole: string;
    subnetIds: string[];
    instanceType: string;
    capacityType: 'ON_DEMAND' | 'SPOT';
    minSize: number;
    desiredSize: number;
    maxSize: number;
  },
) {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new CreateNodegroupCommand({
      clusterName: params.clusterName,
      nodegroupName: params.nodegroupName,
      nodeRole: params.nodeRole,
      subnets: params.subnetIds,
      instanceTypes: [params.instanceType],
      capacityType: params.capacityType as CapacityTypes,
      scalingConfig: {
        minSize: params.minSize,
        desiredSize: params.desiredSize,
        maxSize: params.maxSize,
      },
    }),
  );
  return {
    nodegroupName: res.nodegroup?.nodegroupName ?? params.nodegroupName,
    status: res.nodegroup?.status ?? 'CREATING',
  };
}

export async function deleteEksNodegroup(
  credentials: AwsCredentialsInput,
  clusterName: string,
  nodegroupName: string,
) {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new DeleteNodegroupCommand({ clusterName, nodegroupName }),
  );
  return { status: res.nodegroup?.status ?? 'DELETING' };
}

export async function installEksAddon(
  credentials: AwsCredentialsInput,
  clusterName: string,
  addonName: string,
) {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new CreateAddonCommand({
      clusterName,
      addonName,
      resolveConflicts: 'OVERWRITE',
    }),
  );
  return { addonName: res.addon?.addonName ?? addonName, status: res.addon?.status ?? 'CREATING' };
}

export async function removeEksAddon(
  credentials: AwsCredentialsInput,
  clusterName: string,
  addonName: string,
): Promise<void> {
  const client = new EKSClient(buildAwsClientConfig(credentials));
  await client.send(new DeleteAddonCommand({ clusterName, addonName }));
}
