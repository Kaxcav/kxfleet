/**
 * O Expo (SDK 57) troca o `fetch` global pelo `expo/fetch`, cuja resposta não é instância do
 * `Response` global (o do polyfill do React Native). O `openapi-fetch` recusa, com "onResponse: must
 * return new Response()", qualquer resposta devolvida por um middleware que não seja `instanceof
 * Response` — inclusive a própria resposta original. Por isso o middleware devolve `undefined` quando
 * não muda nada e, quando troca a resposta (nova tentativa depois de renovar o token), a converte para
 * o `Response` global com esta função.
 */
export interface ResponseLike {
  status: number;
  statusText?: string;
  headers: { forEach(callback: (value: string, key: string) => void): void };
  text(): Promise<string>;
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

export async function toGlobalResponse(response: ResponseLike): Promise<Response> {
  if (response instanceof Response) return response;
  const headers = new Headers();
  response.headers.forEach((value, key) => headers.append(key, value));
  const body = NULL_BODY_STATUSES.has(response.status) ? null : await response.text();
  return new Response(body, { status: response.status, statusText: response.statusText ?? "", headers });
}
