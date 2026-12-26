import type { Edition } from '../types';
export type ReviewStatus = 'dated'|'rolling'|'pending'|'tracking';
export type ReviewKey = 'all'|ReviewStatus;
export const reviewLabels: Record<ReviewKey,string>;
export function reviewStatus(edition?: Edition): ReviewStatus;
export function reviewTotals(rows: {status: ReviewStatus}[]): Record<ReviewKey,number>;
