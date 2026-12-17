import {
  CostExplorerClient,
  GetCostAndUsageCommand,
} from '@aws-sdk/client-cost-explorer';
import { BudgetsClient, DescribeBudgetsCommand } from '@aws-sdk/client-budgets';
import { listEc2Instances } from './ec2Service.js';
import { listRdsResources } from './rdsService.js';
import { listEksClusters } from './containersService.js';
import { listEcrRepositories } from './containersService.js';
import { listS3Buckets } from './s3Service.js';
import { listLambdaFunctions } from './lambdaService.js';
import { buildAwsClientConfig, formatAwsError } from './awsClientFactory.js';
import type { AwsCallerIdentity, AwsCredentialsInput } from '../types/aws.js';

export interface ServiceSpendItem {
  service: string;
  grossUsageUsd: number;
  creditsAppliedUsd: number;
  netCostUsd: number;
  sharePercent: number;
}

export interface AwsBudgetSummary {
  budgetName: string;
  limitAmountUsd: number;
  actualSpendUsd: number;
  forecastedSpendUsd?: number;
  budgetType: string;
  timeUnit: string;
}

export interface ActiveResourceBurnItem {
  service: string;
  resourceName: string;
  detail: string;
  status: string;
  estimatedHourlyUsd: number;
  estimatedMonthlyUsd: number;
  note: string;
}

export interface CreditsAndBillingReport {
  periodStart: string;
  periodEnd: string;
  currency: string;
  costExplorerAvailable: boolean;
  costExplorerMessage?: string;
  grossUsageUsd: number;
  creditsUsedMtdUsd: number;
  netCostMtdUsd: number;
  serviceBreakdown: ServiceSpendItem[];
  budgetsAvailable: boolean;
  budgetsMessage?: string;
  budgets: AwsBudgetSummary[];
  activeResourceBurn: ActiveResourceBurnItem[];
  estimatedActiveMonthlyUsd: number;
  creditBalanceApiNote: string;
}

function getMonthToDateWindow(): { start: string; end: string } {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const start = `${year}-${month}-01`;

  // Cost Explorer End date is exclusive; use tomorrow UTC so today's MTD is included
  const tomorrow = new Date(Date.UTC(year, now.getUTCMonth(), now.getUTCDate() + 1));
  const end = tomorrow.toISOString().slice(0, 10);
  return { start, end };
}

function roundUsd(val: number): number {
  return Math.round(val * 10000) / 10000;
}

export async function getCreditsAndBillingReport(
  credentials: AwsCredentialsInput,
  identity: AwsCallerIdentity,
): Promise<CreditsAndBillingReport> {
  const { start, end } = getMonthToDateWindow();

  // Cost Explorer & Budgets endpoints live in us-east-1 globally
  const billingConfig = {
    ...buildAwsClientConfig(credentials),
    region: 'us-east-1',
  };

  let costExplorerAvailable = false;
  let costExplorerMessage: string | undefined;
  let grossUsageUsd = 0;
  let creditsUsedMtdUsd = 0;
  let netCostMtdUsd = 0;
  let currency = 'USD';
  let serviceBreakdown: ServiceSpendItem[] = [];

  try {
    const ce = new CostExplorerClient(billingConfig);

    // 1. Query MTD totals grouped by RECORD_TYPE (Usage vs Credit vs Refund/Tax)
    const recordRes = await ce.send(
      new GetCostAndUsageCommand({
        TimePeriod: { Start: start, End: end },
        Granularity: 'MONTHLY',
        Metrics: ['UnblendedCost'],
        GroupBy: [{ Type: 'DIMENSION', Key: 'RECORD_TYPE' }],
      }),
    );

    for (const period of recordRes.ResultsByTime ?? []) {
      for (const group of period.Groups ?? []) {
        const recordType = group.Keys?.[0] ?? '';
        const amt = Number(group.Metrics?.UnblendedCost?.Amount ?? 0);
        currency = group.Metrics?.UnblendedCost?.Unit ?? currency;

        if (recordType === 'Credit') {
          // AWS represents applied credits as negative amounts
          creditsUsedMtdUsd += Math.abs(amt);
        } else if (recordType === 'Usage') {
          grossUsageUsd += amt;
        }
        netCostMtdUsd += amt;
      }
    }

    // 2. Query MTD Usage vs Credits grouped by SERVICE
    const [usageBySvcRes, creditsBySvcRes] = await Promise.all([
      ce.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: start, End: end },
          Granularity: 'MONTHLY',
          Metrics: ['UnblendedCost'],
          GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
          Filter: {
            Dimensions: {
              Key: 'RECORD_TYPE',
              Values: ['Usage'],
            },
          },
        }),
      ),
      ce.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: start, End: end },
          Granularity: 'MONTHLY',
          Metrics: ['UnblendedCost'],
          GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
          Filter: {
            Dimensions: {
              Key: 'RECORD_TYPE',
              Values: ['Credit'],
            },
          },
        }),
      ),
    ]);

    const serviceMap = new Map<
      string,
      { grossUsageUsd: number; creditsAppliedUsd: number }
    >();

    for (const period of usageBySvcRes.ResultsByTime ?? []) {
      for (const group of period.Groups ?? []) {
        const svc = group.Keys?.[0] ?? 'Other';
        const amt = Number(group.Metrics?.UnblendedCost?.Amount ?? 0);
        const existing = serviceMap.get(svc) ?? {
          grossUsageUsd: 0,
          creditsAppliedUsd: 0,
        };
        existing.grossUsageUsd += amt;
        serviceMap.set(svc, existing);
      }
    }

    for (const period of creditsBySvcRes.ResultsByTime ?? []) {
      for (const group of period.Groups ?? []) {
        const svc = group.Keys?.[0] ?? 'Other';
        const amt = Math.abs(Number(group.Metrics?.UnblendedCost?.Amount ?? 0));
        const existing = serviceMap.get(svc) ?? {
          grossUsageUsd: 0,
          creditsAppliedUsd: 0,
        };
        existing.creditsAppliedUsd += amt;
        serviceMap.set(svc, existing);
      }
    }

    const totalGross = Array.from(serviceMap.values()).reduce(
      (acc, v) => acc + Math.max(0, v.grossUsageUsd),
      0,
    );

    serviceBreakdown = Array.from(serviceMap.entries())
      .map(([service, vals]) => {
        const net = Math.max(0, vals.grossUsageUsd - vals.creditsAppliedUsd);
        const share =
          totalGross > 0 ? (Math.max(0, vals.grossUsageUsd) / totalGross) * 100 : 0;
        return {
          service,
          grossUsageUsd: roundUsd(vals.grossUsageUsd),
          creditsAppliedUsd: roundUsd(vals.creditsAppliedUsd),
          netCostUsd: roundUsd(net),
          sharePercent: Math.round(share * 10) / 10,
        };
      })
      .filter((item) => item.grossUsageUsd > 0 || item.creditsAppliedUsd > 0)
      .sort((a, b) => b.grossUsageUsd - a.grossUsageUsd);

    costExplorerAvailable = true;
  } catch (err) {
    costExplorerMessage = formatAwsError(err, 'AWS Cost Explorer (ce:GetCostAndUsage)').message;
  }

  // 3. Query AWS Budgets if permitted
  let budgetsAvailable = false;
  let budgetsMessage: string | undefined;
  let budgets: AwsBudgetSummary[] = [];

  try {
    const budgetsClient = new BudgetsClient(billingConfig);
    const bRes = await budgetsClient.send(
      new DescribeBudgetsCommand({
        AccountId: identity.accountId,
        MaxResults: 20,
      }),
    );
    budgets = (bRes.Budgets ?? []).map((b) => ({
      budgetName: b.BudgetName ?? 'Budget',
      limitAmountUsd: Number(b.BudgetLimit?.Amount ?? 0),
      actualSpendUsd: Number(b.CalculatedSpend?.ActualSpend?.Amount ?? 0),
      forecastedSpendUsd: b.CalculatedSpend?.ForecastedSpend?.Amount
        ? Number(b.CalculatedSpend.ForecastedSpend.Amount)
        : undefined,
      budgetType: b.BudgetType ?? 'COST',
      timeUnit: b.TimeUnit ?? 'MONTHLY',
    }));
    budgetsAvailable = true;
  } catch (err) {
    budgetsMessage = formatAwsError(err, 'AWS Budgets (budgets:ViewBudget)').message;
  }

  // 4. Live Active Resource Burn Scan in active region (real-time indicator!)
  const activeResourceBurn: ActiveResourceBurnItem[] = [];
  const [ec2List, rdsRes, eksList, ecrList, s3List, lambdaList] = await Promise.all([
    listEc2Instances(credentials).catch(() => []),
    listRdsResources(credentials).catch(() => ({ instances: [], clusters: [] })),
    listEksClusters(credentials).catch(() => []),
    listEcrRepositories(credentials).catch(() => []),
    listS3Buckets(credentials).catch(() => []),
    listLambdaFunctions(credentials).catch(() => []),
  ]);

  for (const inst of ec2List) {
    if (inst.state === 'running') {
      const hourly = inst.instanceType.includes('micro')
        ? 0.0104
        : inst.instanceType.includes('small')
          ? 0.0208
          : inst.instanceType.includes('medium')
            ? 0.0416
            : 0.08;
      activeResourceBurn.push({
        service: 'Amazon EC2',
        resourceName: `${inst.name} (${inst.instanceId})`,
        detail: `${inst.instanceType} • ${inst.availabilityZone ?? credentials.region}`,
        status: inst.state,
        estimatedHourlyUsd: hourly,
        estimatedMonthlyUsd: roundUsd(hourly * 730),
        note: 'Running compute instance (stop when idle to save credits)',
      });
    }
  }

  for (const db of rdsRes.instances) {
    if (db.status === 'available') {
      const hourly = db.freeTierEligibleClass ? 0.017 : 0.068;
      activeResourceBurn.push({
        service: 'Amazon RDS',
        resourceName: db.dbInstanceIdentifier,
        detail: `${db.engine} • ${db.dbInstanceClass} • ${db.allocatedStorageGb} GB`,
        status: db.status,
        estimatedHourlyUsd: hourly,
        estimatedMonthlyUsd: roundUsd(hourly * 730),
        note: db.freeTierEligibleClass
          ? 'Free-tier eligible class (billed if Free Tier hours exhausted)'
          : 'Active relational database compute',
      });
    }
  }

  for (const cluster of eksList) {
    const nodeCount = cluster.nodegroups.reduce((a, n) => a + n.desiredSize, 0);
    const hourly = 0.1 + nodeCount * 0.0416;
    activeResourceBurn.push({
      service: 'Amazon EKS',
      resourceName: cluster.name,
      detail: `v${cluster.version} • ${nodeCount} worker node${nodeCount === 1 ? '' : 's'}`,
      status: cluster.status,
      estimatedHourlyUsd: roundUsd(hourly),
      estimatedMonthlyUsd: roundUsd(hourly * 730),
      note: 'EKS control plane bills $0.10/hr continuously while cluster exists',
    });
  }

  if (ecrList.length > 0) {
    activeResourceBurn.push({
      service: 'Amazon ECR',
      resourceName: `${ecrList.length} container repositor${ecrList.length === 1 ? 'y' : 'ies'}`,
      detail: `Region ${credentials.region}`,
      status: 'active',
      estimatedHourlyUsd: 0,
      estimatedMonthlyUsd: 0,
      note: 'Free up to 500 MB/month (private); $0.10/GB-month thereafter',
    });
  }

  if (s3List.length > 0) {
    activeResourceBurn.push({
      service: 'Amazon S3',
      resourceName: `${s3List.length} bucket${s3List.length === 1 ? '' : 's'}`,
      detail: 'Object storage',
      status: 'active',
      estimatedHourlyUsd: 0,
      estimatedMonthlyUsd: 0,
      note: '5 GB Free Tier (12 mo), ~$0.023/GB-month standard',
    });
  }

  if (lambdaList.length > 0) {
    activeResourceBurn.push({
      service: 'AWS Lambda',
      resourceName: `${lambdaList.length} function${lambdaList.length === 1 ? '' : 's'}`,
      detail: `Region ${credentials.region}`,
      status: 'active',
      estimatedHourlyUsd: 0,
      estimatedMonthlyUsd: 0,
      note: 'Always Free: 1M requests + 400,000 GB-sec/month',
    });
  }

  const estimatedActiveMonthlyUsd = roundUsd(
    activeResourceBurn.reduce((acc, item) => acc + item.estimatedMonthlyUsd, 0),
  );

  return {
    periodStart: start,
    periodEnd: end,
    currency,
    costExplorerAvailable,
    costExplorerMessage,
    grossUsageUsd: roundUsd(grossUsageUsd),
    creditsUsedMtdUsd: roundUsd(creditsUsedMtdUsd),
    netCostMtdUsd: roundUsd(Math.max(0, netCostMtdUsd)),
    serviceBreakdown,
    budgetsAvailable,
    budgetsMessage,
    budgets,
    activeResourceBurn,
    estimatedActiveMonthlyUsd,
    creditBalanceApiNote:
      'AWS does not expose total remaining promotional credit wallet balance over IAM/SDK APIs. Enter your total credit allowance below to calculate remaining credits against live Cost Explorer credit usage.',
  };
}
