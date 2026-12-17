import type { AwsCredentialsInput } from '../types/aws.js';

export function buildAwsClientConfig(credentials: AwsCredentialsInput) {
  return {
    region: credentials.region,
    credentials: {
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
      ...(credentials.sessionToken ? { sessionToken: credentials.sessionToken } : {}),
    },
    ...(credentials.endpoint ? { endpoint: credentials.endpoint } : {}),
    maxAttempts: 2,
  };
}

export interface FormattedAwsError {
  code: string;
  statusCode?: number;
  message: string;
  isAccessDenied: boolean;
}

export function formatAwsError(err: unknown, context?: string): FormattedAwsError {
  if (err && typeof err === 'object') {
    const awsErr = err as {
      name?: string;
      Code?: string;
      message?: string;
      $metadata?: { httpStatusCode?: number };
      $response?: { headers?: Record<string, string> };
    };

    const name = awsErr.Code || awsErr.name || 'AwsError';
    const statusCode = awsErr.$metadata?.httpStatusCode;
    const rawMessage = awsErr.message || 'Unknown AWS error';
    const bucketRegion = awsErr.$response?.headers?.['x-amz-bucket-region'];

    if (statusCode === 301 || name === 'PermanentRedirect') {
      return {
        code: 'PermanentRedirect',
        statusCode: 301,
        isAccessDenied: false,
        message: bucketRegion
          ? `Region mismatch: resource belongs to "${bucketRegion}". Switch region to "${bucketRegion}".`
          : 'Region mismatch (301 PermanentRedirect). Verify the selected AWS region.',
      };
    }

    if (
      name === 'InvalidClientTokenId' ||
      name === 'InvalidAccessKeyId' ||
      name === 'UnrecognizedClientException'
    ) {
      return {
        code: name,
        statusCode,
        isAccessDenied: false,
        message: 'Invalid AWS Access Key ID or security token is unrecognized in this region.',
      };
    }

    if (name === 'SignatureDoesNotMatch') {
      return {
        code: name,
        statusCode,
        isAccessDenied: false,
        message: 'Invalid AWS Secret Access Key (SignatureDoesNotMatch).',
      };
    }

    if (name === 'ExpiredToken' || name === 'ExpiredTokenException' || name === 'InvalidToken') {
      return {
        code: name,
        statusCode,
        isAccessDenied: false,
        message: 'AWS Session Token is invalid or expired.',
      };
    }

    const isAccessDenied =
      statusCode === 403 ||
      name === 'AccessDenied' ||
      name === 'AccessDeniedException' ||
      name === 'UnauthorizedOperation' ||
      name === 'AuthorizationError';

    if (isAccessDenied) {
      return {
        code: name,
        statusCode: statusCode ?? 403,
        isAccessDenied: true,
        message: context
          ? `Access Denied for ${context}: ${rawMessage}`
          : `Access Denied (403): ${rawMessage}`,
      };
    }

    return {
      code: name,
      statusCode,
      isAccessDenied: false,
      message: rawMessage,
    };
  }

  return {
    code: 'UnknownError',
    isAccessDenied: false,
    message: String(err),
  };
}
