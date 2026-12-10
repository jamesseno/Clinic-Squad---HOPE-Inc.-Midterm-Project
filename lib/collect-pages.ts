interface PageResult<T, Error> {
  data: T[] | null;
  error: Error | null;
}

export async function collectPages<T, Error extends { code?:string }>(load: (first: number, last: number) => PromiseLike<PageResult<T, Error>>) {
  const size = 250;
  const records: T[] = [];
  for (let first = 0; ; first += size) {
    const result = await load(first, first + size - 1);
    if (first > 0 && result.error?.code === "PGRST103") return {data:records,error:null};
    if (result.error) return { data: null, error: result.error };
    const items = result.data ?? [];
    records.push(...items);
    if (items.length < size) return { data: records, error: null };
  }
}
