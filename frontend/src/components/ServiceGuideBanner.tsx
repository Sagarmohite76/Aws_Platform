import { useState } from 'react';
import { BookOpen, Check, ChevronUp, Copy, Terminal } from 'lucide-react';
import { SERVICE_GUIDES } from '../data/learningGuides';
import type { ServiceId } from '../types/aws';

interface ServiceGuideBannerProps {
  serviceId: Exclude<ServiceId, 'overview' | 'labs'>;
}

type GuideTab = 'concepts' | 'iam' | 'cli';

function cleanBackticks(text: string): string {
  return text.replace(/`/g, '');
}

export function ServiceGuideBanner({ serviceId }: ServiceGuideBannerProps) {
  const guide = SERVICE_GUIDES[serviceId];
  const [activeTab, setActiveTab] = useState<GuideTab | null>(null);
  const [copied, setCopied] = useState(false);

  function toggleTab(tab: GuideTab) {
    setActiveTab((prev) => (prev === tab ? null : tab));
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <section className={`card guide-banner ${activeTab ? 'expanded' : 'compact'}`}>
      <div className="guide-bar">
        <div className="guide-bar-left">
          <BookOpen size={15} className="text-blue" />
          <strong className="guide-short-title">{guide.title}</strong>
          <span className="guide-short-sep">•</span>
          <span className="guide-short-tagline truncate">{guide.tagline}</span>
        </div>

        <div className="tab-pills">
          <button
            type="button"
            className={`tab-pill ${activeTab === 'concepts' ? 'active' : ''}`}
            onClick={() => toggleTab('concepts')}
          >
            Quick Lab
          </button>
          <button
            type="button"
            className={`tab-pill ${activeTab === 'iam' ? 'active' : ''}`}
            onClick={() => toggleTab('iam')}
          >
            IAM Policy
          </button>
          <button
            type="button"
            className={`tab-pill ${activeTab === 'cli' ? 'active' : ''}`}
            onClick={() => toggleTab('cli')}
          >
            CLI
          </button>
          {activeTab && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setActiveTab(null)}
              title="Collapse guide"
              aria-label="Collapse guide"
            >
              <ChevronUp size={15} />
            </button>
          )}
        </div>
      </div>

      {activeTab === 'concepts' && (
        <div className="guide-body">
          <div className="guide-grid">
            <div>
              <h4>Key Concepts</h4>
              <ul className="guide-list">
                {guide.concepts.slice(0, 2).map((c) => (
                  <li key={c}>{cleanBackticks(c)}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4>Lab Steps</h4>
              <ol className="guide-list">
                {guide.labSteps.slice(0, 3).map((step) => (
                  <li key={step}>{cleanBackticks(step)}</li>
                ))}
              </ol>
            </div>
          </div>
          <div className="free-tier-note">
            <strong>Cost Tip:</strong> {cleanBackticks(guide.freeTierTip)}
          </div>
        </div>
      )}

      {activeTab === 'iam' && (
        <div className="guide-body">
          <div className="code-panel">
            <div className="code-panel-bar">
              <span>Minimum Student IAM Policy</span>
              <button
                type="button"
                className="btn-chip"
                onClick={() => copyText(guide.iamPolicyJson)}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy JSON'}
              </button>
            </div>
            <pre>{guide.iamPolicyJson}</pre>
          </div>
        </div>
      )}

      {activeTab === 'cli' && (
        <div className="guide-body">
          <div className="code-panel">
            <div className="code-panel-bar">
              <span>
                <Terminal size={13} /> AWS CLI
              </span>
              <button
                type="button"
                className="btn-chip"
                onClick={() => copyText(guide.cliExamples.join('\n'))}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy CLI'}
              </button>
            </div>
            <pre>{guide.cliExamples.join('\n')}</pre>
          </div>
        </div>
      )}
    </section>
  );
}
