import type { Lobby } from '../contracts';
import { makeLobby, type LobbyOptions } from './lobby';

export { ALPHABET, CODE_LENGTH, cleanCode, type LobbyNote, type LobbyOptions } from './lobby';
export { NetError, type NetErrorCode } from './transport';
export { NetMatch as OnlineMatch } from './online';

/** Weighs little on its own. PeerJS and the relay arrive only when a room is opened or joined. */
export const createLobby = (opts?: LobbyOptions): Lobby => makeLobby(opts);
