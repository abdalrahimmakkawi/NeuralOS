// Range lookup only. SHA-1 is the service's lookup format, never a stored credential.
export async function screenSignup(password: string, send = fetch) {
  let leaked = false;
  try {
    const bytes = await crypto.subtle.digest(
      "SHA-1",
      new TextEncoder().encode(password),
    );
    const digest = Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, "0"),
    )
      .join("")
      .toUpperCase();
    const response = await send(
      "https://api.pwnedpasswords.com/range/" + digest.slice(0, 5),
      {
        headers: { "Add-Padding": "true" },
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) throw Error();
    const rows = (await response.text()).trim().split(/\r?\n/);
    if (rows.length < 800 || rows.length > 5000) throw Error();
    let real = false;
    for (const row of rows) {
      if (!/^[A-F0-9]{35}:\d{1,12}$/i.test(row)) throw Error();
      if (Number(row.slice(36)) > 0) {
        real = true;
        if (row.slice(0, 35).toUpperCase() === digest.slice(5)) leaked = true;
      }
    }
    if (!real) throw Error();
  } catch {
    throw Error("Password safety check unavailable. Please retry shortly.");
  }
  if (leaked)
    throw Error(
      "This password appeared in a data breach. Choose a unique password.",
    );
}
