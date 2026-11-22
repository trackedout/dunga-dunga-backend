import { Model, Document } from 'mongoose';

export interface ILeaguePhasePlayerStats {
  total: number;
  easy: number;
  medium: number;
  hard: number;
  deadly: number;
  deepFrost: number;
  wins: number;
  losses: number;
  tomesSubmitted: number;
}

export interface ILeaguePhaseStats {
  leagueSlug: string;
  phase: number;
  player: string;
  stats: ILeaguePhasePlayerStats;
}

export interface ILeaguePhaseStatsDoc extends ILeaguePhaseStats, Document {}

export interface ILeaguePhaseStatsModel extends Model<ILeaguePhaseStatsDoc> {}
