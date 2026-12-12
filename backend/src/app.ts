import cors from 'cors';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createCorsOptions } from './config/cors';
import { getJwtConfig } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import authRouter from './routes/auth.routes';
import bookingsRouter from './routes/bookings.routes';
import eventsRouter from './routes/events.routes';

if (process.env.NODE_ENV !== 'test') {
  dotenv.config();
}

// Validate required configuration before accepting application requests.
getJwtConfig();
const corsOptions = createCorsOptions();

const app = express();

app.use(cors(corsOptions));
app.use(express.json());

app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/events', eventsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
