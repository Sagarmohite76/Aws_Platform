import {
  CreateDBInstanceCommand,
  CreateDBSnapshotCommand,
  DeleteDBInstanceCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  DescribeDBSnapshotsCommand,
  RDSClient,
  RebootDBInstanceCommand,
  StartDBInstanceCommand,
  StopDBInstanceCommand,
} from '@aws-sdk/client-rds';
import { buildAwsClientConfig } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

export interface RdsInstanceSummary {
  dbInstanceIdentifier: string;
  dbInstanceArn: string;
  engine: string;
  engineVersion: string;
  dbInstanceClass: string;
  status: string;
  endpointAddress?: string;
  endpointPort?: number;
  dbName?: string;
  masterUsername?: string;
  allocatedStorageGb: number;
  storageType?: string;
  multiAZ: boolean;
  publiclyAccessible: boolean;
  availabilityZone?: string;
  freeTierEligibleClass: boolean;
  vpcSecurityGroupIds: string[];
  parameterGroup?: string;
  connectionTemplate?: string;
}

export interface RdsClusterSummary {
  dbClusterIdentifier: string;
  engine: string;
  engineVersion: string;
  status: string;
  endpoint?: string;
  readerEndpoint?: string;
  port?: number;
  databaseName?: string;
}

export interface RdsSnapshotSummary {
  dbSnapshotIdentifier: string;
  dbInstanceIdentifier: string;
  engine: string;
  status: string;
  allocatedStorageGb: number;
  snapshotType: string;
  snapshotCreateTime?: string;
}

function buildConnectionTemplate(
  engine: string,
  username?: string,
  host?: string,
  port?: number,
  dbName?: string,
): string | undefined {
  if (!host) return undefined;
  const user = username || 'admin';
  const db = dbName || 'postgres';
  const normalized = engine.toLowerCase();

  if (normalized.includes('postgres')) {
    return `postgresql://${user}:<YOUR_PASSWORD>@${host}:${port ?? 5432}/${db}`;
  }
  if (normalized.includes('mysql') || normalized.includes('mariadb')) {
    return `mysql://${user}:<YOUR_PASSWORD>@${host}:${port ?? 3306}/${dbName || 'mydb'}`;
  }
  if (normalized.includes('sqlserver')) {
    return `sqlserver://${user}:<YOUR_PASSWORD>@${host}:${port ?? 1433};database=${dbName || 'master'}`;
  }
  return `${engine}://${host}:${port ?? ''}`;
}

export async function listRdsResources(credentials: AwsCredentialsInput): Promise<{
  instances: RdsInstanceSummary[];
  clusters: RdsClusterSummary[];
  snapshots: RdsSnapshotSummary[];
}> {
  const client = new RDSClient(buildAwsClientConfig(credentials));

  const [instancesRes, clustersRes, snapshotsRes] = await Promise.all([
    client.send(new DescribeDBInstancesCommand({ MaxRecords: 50 })),
    client.send(new DescribeDBClustersCommand({ MaxRecords: 50 })).catch(() => ({
      DBClusters: [],
    })),
    client.send(new DescribeDBSnapshotsCommand({ MaxRecords: 30 })).catch(() => ({
      DBSnapshots: [],
    })),
  ]);

  const instances: RdsInstanceSummary[] = (instancesRes.DBInstances ?? []).map((db) => {
    const engine = db.Engine ?? 'unknown';
    const cls = db.DBInstanceClass ?? '';
    return {
      dbInstanceIdentifier: db.DBInstanceIdentifier ?? 'unknown',
      dbInstanceArn: db.DBInstanceArn ?? '',
      engine,
      engineVersion: db.EngineVersion ?? '',
      dbInstanceClass: cls,
      status: db.DBInstanceStatus ?? 'unknown',
      endpointAddress: db.Endpoint?.Address,
      endpointPort: db.Endpoint?.Port,
      dbName: db.DBName,
      masterUsername: db.MasterUsername,
      allocatedStorageGb: db.AllocatedStorage ?? 0,
      storageType: db.StorageType,
      multiAZ: Boolean(db.MultiAZ),
      publiclyAccessible: Boolean(db.PubliclyAccessible),
      availabilityZone: db.AvailabilityZone,
      freeTierEligibleClass: cls === 'db.t3.micro' || cls === 'db.t4g.micro',
      vpcSecurityGroupIds: (db.VpcSecurityGroups ?? [])
        .map((sg) => sg.VpcSecurityGroupId ?? '')
        .filter(Boolean),
      parameterGroup: db.DBParameterGroups?.[0]?.DBParameterGroupName,
      connectionTemplate: buildConnectionTemplate(
        engine,
        db.MasterUsername,
        db.Endpoint?.Address,
        db.Endpoint?.Port,
        db.DBName,
      ),
    };
  });

  const clusters: RdsClusterSummary[] = (clustersRes.DBClusters ?? []).map((c) => ({
    dbClusterIdentifier: c.DBClusterIdentifier ?? 'unknown',
    engine: c.Engine ?? 'unknown',
    engineVersion: c.EngineVersion ?? '',
    status: c.Status ?? 'unknown',
    endpoint: c.Endpoint,
    readerEndpoint: c.ReaderEndpoint,
    port: c.Port,
    databaseName: c.DatabaseName,
  }));

  const snapshots: RdsSnapshotSummary[] = (snapshotsRes.DBSnapshots ?? []).map((s) => ({
    dbSnapshotIdentifier: s.DBSnapshotIdentifier ?? 'unknown',
    dbInstanceIdentifier: s.DBInstanceIdentifier ?? 'unknown',
    engine: s.Engine ?? 'unknown',
    status: s.Status ?? 'unknown',
    allocatedStorageGb: s.AllocatedStorage ?? 0,
    snapshotType: s.SnapshotType ?? 'manual',
    snapshotCreateTime: s.SnapshotCreateTime
      ? s.SnapshotCreateTime.toISOString()
      : undefined,
  }));

  return { instances, clusters, snapshots };
}

export async function controlRdsInstance(
  credentials: AwsCredentialsInput,
  dbInstanceIdentifier: string,
  action: 'start' | 'stop' | 'reboot' | 'delete',
) {
  const client = new RDSClient(buildAwsClientConfig(credentials));
  if (action === 'start') {
    const res = await client.send(
      new StartDBInstanceCommand({ DBInstanceIdentifier: dbInstanceIdentifier }),
    );
    return {
      dbInstanceIdentifier,
      status: res.DBInstance?.DBInstanceStatus ?? 'starting',
    };
  }
  if (action === 'reboot') {
    const res = await client.send(
      new RebootDBInstanceCommand({ DBInstanceIdentifier: dbInstanceIdentifier }),
    );
    return {
      dbInstanceIdentifier,
      status: res.DBInstance?.DBInstanceStatus ?? 'rebooting',
    };
  }
  if (action === 'delete') {
    const res = await client.send(
      new DeleteDBInstanceCommand({
        DBInstanceIdentifier: dbInstanceIdentifier,
        SkipFinalSnapshot: true,
        DeleteAutomatedBackups: true,
      }),
    );
    return {
      dbInstanceIdentifier,
      status: res.DBInstance?.DBInstanceStatus ?? 'deleting',
    };
  }

  const res = await client.send(
    new StopDBInstanceCommand({ DBInstanceIdentifier: dbInstanceIdentifier }),
  );
  return {
    dbInstanceIdentifier,
    status: res.DBInstance?.DBInstanceStatus ?? 'stopping',
  };
}

export async function createRdsSnapshot(
  credentials: AwsCredentialsInput,
  dbInstanceIdentifier: string,
  snapshotIdentifier: string,
) {
  const client = new RDSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new CreateDBSnapshotCommand({
      DBInstanceIdentifier: dbInstanceIdentifier,
      DBSnapshotIdentifier: snapshotIdentifier,
    }),
  );
  return {
    dbSnapshotIdentifier: res.DBSnapshot?.DBSnapshotIdentifier ?? snapshotIdentifier,
    status: res.DBSnapshot?.Status ?? 'creating',
  };
}

export async function createFreeTierLabRdsInstance(
  credentials: AwsCredentialsInput,
  params: {
    dbInstanceIdentifier: string;
    engine: 'postgres' | 'mysql' | 'mariadb';
    masterUsername: string;
    masterUserPassword: string;
    dbName?: string;
    publiclyAccessible: boolean;
  },
) {
  const client = new RDSClient(buildAwsClientConfig(credentials));
  const res = await client.send(
    new CreateDBInstanceCommand({
      DBInstanceIdentifier: params.dbInstanceIdentifier,
      DBInstanceClass: 'db.t3.micro',
      Engine: params.engine,
      MasterUsername: params.masterUsername,
      MasterUserPassword: params.masterUserPassword,
      DBName: params.dbName || undefined,
      AllocatedStorage: 20,
      StorageType: 'gp2',
      PubliclyAccessible: params.publiclyAccessible,
      BackupRetentionPeriod: 1,
      MultiAZ: false,
    }),
  );

  return {
    dbInstanceIdentifier: res.DBInstance?.DBInstanceIdentifier ?? params.dbInstanceIdentifier,
    status: res.DBInstance?.DBInstanceStatus ?? 'creating',
    engine: res.DBInstance?.Engine ?? params.engine,
    dbInstanceClass: res.DBInstance?.DBInstanceClass ?? 'db.t3.micro',
  };
}
