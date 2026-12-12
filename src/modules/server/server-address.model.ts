import mongoose, { Document, Model } from 'mongoose';
import toJSON from '../toJSON/toJSON';

// Where an ECS-backed server can be reached. The job-scheduler reports the private IP of the task it launched
// under the name, so it always holds the latest task's
export interface IServerAddress {
  name: string;
  address: string;
}

export interface IServerAddressDoc extends IServerAddress, Document {}

export type IServerAddressModel = Model<IServerAddressDoc>;

const serverAddressSchema = new mongoose.Schema<IServerAddressDoc, IServerAddressModel>(
  {
    name: { type: String, required: true, unique: true },
    address: { type: String, required: true },
  },
  { timestamps: true, collection: 'serverAddresses' }
);

serverAddressSchema.plugin(toJSON);

const ServerAddress = mongoose.model<IServerAddressDoc, IServerAddressModel>('ServerAddress', serverAddressSchema);

export default ServerAddress;
