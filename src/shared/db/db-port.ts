export interface SqlQueryResult<TRow = Record<string, unknown>> {
  rows: TRow[];
  rowCount: number | null;
}

export interface SqlExecutor {
  query<TRow = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<SqlQueryResult<TRow>>;
}

export interface DbPort extends SqlExecutor {
  transaction<TResult>(
    fn: (client: SqlExecutor) => Promise<TResult>,
  ): Promise<TResult>;
}
