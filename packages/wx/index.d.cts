import type { ChildProcess } from 'node:child_process';
import type WebSocket from 'ws';
import type { OperationGroups } from './generated/groups.cjs';
import type { components, operations, paths } from './generated/schema.cjs';

export type WxEvent = components['schemas']['NativeEvent'];
export type WxSchemas = components['schemas'];
export type WxOpenApiPaths = paths;
export type WxOpenApiOperations = operations;

type OperationId = keyof operations;
type Parameters<Id extends OperationId> = {
  [
    Key in keyof operations[Id]['parameters'] as Key extends 'header'
      ? 'headers'
      : Key extends 'cookie'
        ? never
        : Key
  ]: operations[Id]['parameters'][Key];
};

type Payload<Definition> = Definition extends { content: infer Content }
  ? Content extends { 'multipart/form-data': unknown }
    ? FormData
    : Content extends { 'application/json': infer Body }
      ? Body
      : never
  : never;

type Body<Operation> = Operation extends { requestBody: infer Definition }
  ? { body: Payload<Definition> }
  : Operation extends { requestBody?: infer Definition }
    ? { body?: Payload<Definition> }
    : { body?: never };

type JsonSuccess<Responses> = {
  [Status in keyof Responses]: Status extends number
    ? `${Status}` extends `2${number}`
      ? Payload<Responses[Status]>
      : never
    : never;
}[keyof Responses];

type Options<Id extends OperationId, Mode> = Parameters<Id> &
  Body<operations[Id]> & {
    signal?: AbortSignal;
    timeoutMs?: number;
  } & (Mode extends 'sse' ? { lastEventId?: string } : unknown);

type Result<Id extends OperationId, Mode> = Mode extends 'json'
  ? JsonSuccess<operations[Id]['responses']>
  : Mode extends 'raw'
    ? Response
    : Mode extends 'sse'
      ? AsyncIterable<WxEvent>
      : Mode extends 'websocket'
        ? WebSocket
        : void;

type Operation<Id extends OperationId, Mode> = Mode extends 'json-or-sse'
  ? {
      (
        options: Options<Id, 'sse'> & { stream: true },
      ): Promise<AsyncIterable<WxEvent>>;
      (
        options: Options<Id, 'json'> & { stream?: false },
      ): Promise<Result<Id, 'json'>>;
    }
  : {} extends Options<Id, Mode>
    ? (options?: Options<Id, Mode>) => Promise<Result<Id, Mode>>
    : (options: Options<Id, Mode>) => Promise<Result<Id, Mode>>;

export type WxOperations = {
  readonly [Group in keyof OperationGroups]: {
    readonly [Id in keyof OperationGroups[Group]]: Operation<
      Id & OperationId,
      OperationGroups[Group][Id]
    >;
  };
};

export class WxApiError extends Error {
  constructor(operation: OperationId, status: number, code?: string);
  readonly operation: OperationId;
  readonly status: number;
  readonly code?: string;
}

export class WxClient {
  constructor(options?: {
    port?: number;
    token?: string;
    getToken?: () => Promise<string>;
  });
  readonly api: WxOperations;
  isOnline(): Promise<boolean>;
  listAccounts(): ReturnType<WxOperations['accounts']['listAccounts']>;
}

export function startWxDaemon(options: {
  port: number;
  dataDir: string;
  onReady?: () => void;
}): Promise<ChildProcess>;
