import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  disconnectAwsSession,
  getActiveAwsSession,
  switchAwsRegion,
} from './api/client';
import { CredentialsConnect } from './components/CredentialsConnect';
import { DashboardShell } from './components/DashboardShell';
import { ServiceGuideBanner } from './components/ServiceGuideBanner';
import { BillingCreditsView } from './components/views/BillingCreditsView';
import { DynamoDbView } from './components/views/DynamoDbView';
import { Ec2View } from './components/views/Ec2View';
import { EcrView } from './components/views/EcrView';
import { EksView } from './components/views/EksView';
import { LambdaView } from './components/views/LambdaView';
import { LearningLabsView } from './components/views/LearningLabsView';
import { LogsIamView } from './components/views/LogsIamView';
import { MessagingView } from './components/views/MessagingView';
import { OverviewView } from './components/views/OverviewView';
import { RdsView } from './components/views/RdsView';
import { S3StudioView } from './components/views/S3StudioView';
import type { AwsSessionInfo, ServiceId } from './types/aws';

const SESSION_STORAGE_KEY = 'aws_student_studio_session_id';

export function App() {
  const [session, setSession] = useState<AwsSessionInfo | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [activeService, setActiveService] = useState<ServiceId>('overview');
  const [showGuide, setShowGuide] = useState(true);

  useEffect(() => {
    const savedId = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!savedId) {
      setIsRestoring(false);
      return;
    }

    getActiveAwsSession(savedId)
      .then((restored) => {
        if (restored) {
          setSession(restored);
        } else {
          sessionStorage.removeItem(SESSION_STORAGE_KEY);
        }
      })
      .catch(() => {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      })
      .finally(() => {
        setIsRestoring(false);
      });
  }, []);

  const handleSessionExpired = useCallback(() => {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    setSession(null);
  }, []);

  function handleConnected(newSession: AwsSessionInfo) {
    sessionStorage.setItem(SESSION_STORAGE_KEY, newSession.sessionId);
    setSession(newSession);
    setActiveService('overview');
  }

  async function handleDisconnect() {
    if (session) {
      try {
        await disconnectAwsSession(session.sessionId);
      } catch {
        // ignore network errors on disconnect
      }
    }
    handleSessionExpired();
  }

  async function handleChangeRegion(region: string) {
    if (!session) return;
    const updated = await switchAwsRegion(session.sessionId, region);
    sessionStorage.setItem(SESSION_STORAGE_KEY, updated.sessionId);
    setSession(updated);
  }

  if (isRestoring) {
    return (
      <div className="restoring-screen">
        <div className="card restoring-card">
          <Loader2 size={28} className="spin" />
          <span>Restoring AWS Student Studio session...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return <CredentialsConnect onConnected={handleConnected} />;
  }

  return (
    <DashboardShell
      session={session}
      activeService={activeService}
      onSelectService={setActiveService}
      onChangeRegion={handleChangeRegion}
      onDisconnect={handleDisconnect}
      showGuide={showGuide}
      onToggleGuide={() => setShowGuide((v) => !v)}
    >
      {showGuide && activeService !== 'overview' && activeService !== 'labs' && (
        <div className="guide-wrap">
          <ServiceGuideBanner serviceId={activeService} />
        </div>
      )}

      {activeService === 'overview' && (
        <OverviewView
          session={session}
          onNavigate={setActiveService}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'billing' && (
        <BillingCreditsView
          session={session}
          onNavigate={setActiveService}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 's3' && (
        <S3StudioView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'lambda' && (
        <LambdaView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'rds' && (
        <RdsView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'dynamodb' && (
        <DynamoDbView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'ec2' && (
        <Ec2View
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'ecr' && (
        <EcrView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'eks' && (
        <EksView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'messaging' && (
        <MessagingView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'logs-iam' && (
        <LogsIamView
          session={session}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {activeService === 'labs' && (
        <LearningLabsView onNavigate={setActiveService} />
      )}
    </DashboardShell>
  );
}

export default App;
