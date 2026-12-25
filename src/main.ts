const q = new URLSearchParams(location.search)
if (q.has('fly')) import('./dev').then((m) => m.fly(q))
export {}
