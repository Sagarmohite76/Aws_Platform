import {
  CreateRepositoryCommand,
  DeleteRepositoryCommand,
  DescribeImagesCommand,
  DescribeRepositoriesCommand,
  ECRClient,
} from '@aws-sdk/client-ecr';
import {
  DescribeClusterCommand,
  DescribeNodegroupCommand,
  EKSClient,
  ListClustersCommand,
  ListNodegroupsCommand,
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
    createdAt: repo?.createdAt ? repo.createdAt.toISOString() : undefined,
  };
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
        const ngListRes = await client
          .send(new ListNodegroupsCommand({ clusterName: name, maxResults: 20 }))
          .catch(() => ({ nodegroups: [] as string[] }));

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
          nodegroups,
        };
      } catch {
        return {
          name,
          arn: '',
          status: 'UNKNOWN',
          version: '-',
          nodegroups: [],
        };
      }
    }),
  );

  return clusters;
}
