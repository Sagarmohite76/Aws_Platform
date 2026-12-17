import { useState } from 'react';
import { ArrowRight, Check, CheckSquare, Copy, GraduationCap, Square } from 'lucide-react';
import { SERVICE_GUIDES } from '../../data/learningGuides';
import type { ServiceId } from '../../types/aws';

interface LearningLabsViewProps {
  onNavigate: (id: ServiceId) => void;
}

interface LabTask {
  id: string;
  service: ServiceId;
  title: string;
  goal: string;
  level: 'Beginner' | 'Intermediate';
}

const LAB_TASKS: LabTask[] = [
  {
    id: 'lab-sts',
    service: 'logs-iam',
    title: 'Lab 1: IAM Identity & Least Privilege',
    goal: 'Inspect your STS Caller ARN, attached IAM policies, and understand why root keys should never be used in apps.',
    level: 'Beginner',
  },
  {
    id: 'lab-s3',
    service: 's3',
    title: 'Lab 2: S3 Bucket Verification & Website Image Storage',
    goal: 'Test S3 bucket permissions (HeadBucket, ListBucket, PutObject, DeleteObject), upload images, and serve them securely using Presigned URLs.',
    level: 'Beginner',
  },
  {
    id: 'lab-lambda',
    service: 'lambda',
    title: 'Lab 3: Invoke Serverless Lambda & Read CloudWatch Logs',
    goal: 'Send custom JSON event payloads (API Gateway & S3 events) to a Lambda function and inspect live Tail logs.',
    level: 'Beginner',
  },
  {
    id: 'lab-rds',
    service: 'rds',
    title: 'Lab 4: Managed SQL Databases with Amazon RDS',
    goal: 'Inspect PostgreSQL/MySQL endpoints, understand VPC Security Groups, generate `.env` connection strings, and stop idle DBs.',
    level: 'Intermediate',
  },
  {
    id: 'lab-ddb',
    service: 'dynamodb',
    title: 'Lab 5: Serverless NoSQL Modeling in DynamoDB',
    goal: 'Create a Pay-Per-Request table with a Partition Key, insert JSON documents, and scan items.',
    level: 'Beginner',
  },
  {
    id: 'lab-msg',
    service: 'messaging',
    title: 'Lab 6: Event-Driven Decoupling with SQS & SNS',
    goal: 'Send JSON events to an SQS queue, observe visibility timeout during polling, and publish notifications via SNS.',
    level: 'Intermediate',
  },
];

const PROGRESS_KEY = 'aws_student_lab_progress_v1';

export function LearningLabsView({ onNavigate }: LearningLabsViewProps) {
  const [completed, setCompleted] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(PROGRESS_KEY);
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [selectedPolicyService, setSelectedPolicyService] =
    useState<keyof typeof SERVICE_GUIDES>('s3');
  const [copied, setCopied] = useState(false);

  function toggleLab(id: string) {
    setCompleted((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
      return next;
    });
  }

  async function copyPolicy() {
    try {
      await navigator.clipboard.writeText(SERVICE_GUIDES[selectedPolicyService].iamPolicyJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  const doneCount = LAB_TASKS.filter((l) => completed[l.id]).length;

  return (
    <div className="view-stack">
      <section className="card overview-hero">
        <div className="guide-title">
          <div className="icon-badge">
            <GraduationCap size={22} />
          </div>
          <div>
            <h3>AWS Student Hands-On Curriculum</h3>
            <p className="muted">
              Complete these interactive labs using your live AWS account to master core cloud services.
            </p>
          </div>
        </div>
        <div className="progress-pill">
          {doneCount} / {LAB_TASKS.length} Labs Completed
        </div>
      </section>

      <div className="labs-grid">
        {LAB_TASKS.map((lab) => {
          const isDone = Boolean(completed[lab.id]);
          return (
            <article key={lab.id} className={`card lab-card ${isDone ? 'lab-done' : ''}`}>
              <div className="lab-top">
                <span className="tag">{lab.level}</span>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => toggleLab(lab.id)}
                >
                  {isDone ? <CheckSquare size={14} /> : <Square size={14} />}
                  {isDone ? 'Completed' : 'Mark Done'}
                </button>
              </div>
              <h4>{lab.title}</h4>
              <p className="muted">{lab.goal}</p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onNavigate(lab.service)}
              >
                Open Service Lab <ArrowRight size={14} />
              </button>
            </article>
          );
        })}
      </div>

      <section className="card">
        <div className="section-head">
          <div>
            <h3>Student Least-Privilege IAM Policy Reference</h3>
            <p className="muted">
              Select a service to copy the exact IAM policy students need to practice safely.
            </p>
          </div>
          <div className="tab-pills">
            {(Object.keys(SERVICE_GUIDES) as Array<keyof typeof SERVICE_GUIDES>).map(
              (key) => (
                <button
                  key={key}
                  type="button"
                  className={`tab-pill ${selectedPolicyService === key ? 'active' : ''}`}
                  onClick={() => setSelectedPolicyService(key)}
                >
                  {key.toUpperCase()}
                </button>
              ),
            )}
          </div>
        </div>

        <div className="code-panel">
          <div className="code-panel-bar">
            <span>{SERVICE_GUIDES[selectedPolicyService].title} — IAM Policy</span>
            <button type="button" className="btn-chip" onClick={copyPolicy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied JSON' : 'Copy Policy JSON'}
            </button>
          </div>
          <pre>{SERVICE_GUIDES[selectedPolicyService].iamPolicyJson}</pre>
        </div>
      </section>
    </div>
  );
}
