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
import {
  DescribeClusterCommand,
  DescribeNodegroupCommand,
  EKSClient,
  ListAddonsCommand,
  ListClustersCommand,
  ListFargateProfilesCommand,
  ListNodegroupsCommand,
  UpdateNodegroupConfigCommand,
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
  createdAt?: string;
  addons: string[];
  fargateProfiles: string[];
  nodegroups: EksNodegroupSummary[];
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
