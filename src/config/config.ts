import Joi from 'joi';
import 'dotenv/config';

const envVarsSchema = Joi.object()
  .keys({
    NODE_ENV: Joi.string().valid('production', 'development', 'test').required(),
    PORT: Joi.number().default(3000),
    PUBLIC_PORT: Joi.number().default(3001),
    MONGODB_URL: Joi.string().required().description('Mongo DB url'),
    PUBLIC_CORS_ORIGINS: Joi.string().description('Comma-separated allowed origins for public API'),
    FARGATE_DUNGEON_SLOTS: Joi.number().integer().min(0).max(100).description('How many d7xx names have a dXXX-ecs endpoint, from d700'),
  })
  .unknown();

const { value: envVars, error } = envVarsSchema.prefs({ errors: { label: 'key' } }).validate(process.env);

if (error) {
  throw new Error(`Config validation error: ${error.message}`);
}

const config = {
  env: envVars.NODE_ENV,
  port: envVars.PORT,
  mongoose: {
    url: envVars.MONGODB_URL + (envVars.NODE_ENV === 'test' ? '-test' : ''),
    options: {
      useCreateIndex: true,
      useNewUrlParser: true,
      useUnifiedTopology: true,
      poolSize: 50,
    },
  },
  // Unset keeps the whole d700-d799 range, the charts set it to the cluster's ecsReplicas
  fargateDungeonSlots: envVars.FARGATE_DUNGEON_SLOTS as number | undefined,
  publicCorsOrigins: envVars.PUBLIC_CORS_ORIGINS ? (envVars.PUBLIC_CORS_ORIGINS as string).split(',').map((s: string) => s.trim()) : [],
};

export default config;
