import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { dictRouter } from './routes/dict.js';
import { tasksRouter } from './routes/tasks.js';
import { customersRouter } from './routes/customers.js';
import { employeesRouter } from './routes/employees.js';
import { pendingRouter } from './routes/pending.js';
import { approvalsRouter } from './routes/approvals.js';
import { scheduleRouter } from './routes/schedule.js';
import { regionsRouter } from './routes/regions.js';
import { regionScopeRouter } from './routes/regionScope.js';
import { mapRouter } from './routes/map.js';
import { notificationsRouter } from './routes/notifications.js';
import { notFound, errorHandler } from './middleware/error.js';

export const createApp = () => {
  const app = express();
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json());

  // 前端的 baseURL 是 {host}/api/v1
  app.use('/api/v1', healthRouter);
  app.use('/api/v1', authRouter);
  app.use('/api/v1', dictRouter);
  app.use('/api/v1', tasksRouter);
  app.use('/api/v1', customersRouter);
  app.use('/api/v1', employeesRouter);
  app.use('/api/v1', pendingRouter);
  app.use('/api/v1', scheduleRouter);
  app.use('/api/v1', regionsRouter);
  app.use('/api/v1', regionScopeRouter);
  app.use('/api/v1', mapRouter);
  app.use('/api/v1', approvalsRouter);
  app.use('/api/v1', notificationsRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
};
