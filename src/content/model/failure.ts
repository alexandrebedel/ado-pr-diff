export interface Failure {
  message: string;
  status: number;
}

const CODE = /\b(?:TF|VS)\d{4,}\b/;

export function failureHint(status: number): string {
  if (status === 401 || status === 403) {
    return 'Azure DevOps refused the request. Your session may have expired, or you no longer have access to this repository.';
  }
  if (status === 404) {
    return 'Azure DevOps could not find this pull request. It may have been deleted, or you no longer have access to this repository.';
  }
  if (status === 429) return 'Azure DevOps is limiting the requests of your account. Retry in a moment.';
  if (status >= 500) return 'Azure DevOps answered with an error. It is usually temporary: retry in a moment.';
  if (status >= 400) return 'Azure DevOps refused the request.';
  return 'Azure DevOps did not answer. Check your connection, then retry.';
}

export function failureCode(failure: Failure): string {
  const code = CODE.exec(failure.message)?.[0];
  const parts = [code, failure.status > 0 ? String(failure.status) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : failure.message;
}
