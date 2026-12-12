import Joi from 'joi';
import { isEcsBacked } from './serverType';

const ecsBackedName = (value: string, helpers: Joi.CustomHelpers) =>
  isEcsBacked(value) ? value : helpers.message({ custom: '"name" must be an ECS-backed server (d700-d799 or a sandbox slot)' });

export const recordAddress = {
  params: Joi.object().keys({
    name: Joi.string().custom(ecsBackedName).required(),
  }),
  body: Joi.object().keys({
    address: Joi.string()
      .ip({ version: ['ipv4'], cidr: 'forbidden' })
      .required(),
  }),
};
