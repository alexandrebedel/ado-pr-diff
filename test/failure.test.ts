import { describe, expect, it } from 'vitest';
import { failureCode, failureHint } from '../src/content/model/failure';

describe('failureHint', () => {
  it('points at the session and the access rights when Azure DevOps refuses', () => {
    expect(failureHint(401)).toContain('session may have expired');
    expect(failureHint(403)).toBe(failureHint(401));
  });

  it('tells a missing pull request, a rate limit and a server error apart', () => {
    expect(failureHint(404)).toContain('could not find this pull request');
    expect(failureHint(429)).toContain('limiting the requests');
    expect(failureHint(503)).toContain('usually temporary');
    expect(failureHint(400)).toBe('Azure DevOps refused the request.');
  });

  it('blames the connection when there was no answer', () => {
    expect(failureHint(0)).toContain('Check your connection');
  });
});

describe('failureCode', () => {
  it('keeps the Azure DevOps code and the status, not the sentence', () => {
    expect(failureCode({ message: 'TF401019: The Git repository does not exist or you do not have permissions.', status: 403 })).toBe('TF401019 · 403');
    expect(failureCode({ message: 'VS800075: The project does not exist.', status: 404 })).toBe('VS800075 · 404');
  });

  it('falls back to the status, then to the message', () => {
    expect(failureCode({ message: 'Service Unavailable', status: 503 })).toBe('503');
    expect(failureCode({ message: 'Failed to fetch', status: 0 })).toBe('Failed to fetch');
  });
});
