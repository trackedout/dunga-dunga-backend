import { MAX_CONCURRENT_FARGATE_DUNGEONS } from '../server';

// A pool can not hold more than the backend lets run at once
export const MAX_WARM_POOL_COUNT = MAX_CONCURRENT_FARGATE_DUNGEONS;
export const MAX_WARM_POOL_REQUEST_MINUTES = 24 * 60;
