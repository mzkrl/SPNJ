// SuperPNJ — scripts/hash-demo-passwords.ts — buat hash bcrypt cost 10
// untuk akun demo di db/seed.sql (password di seed.sql HANYA placeholder).
// Dijalankan DI VPS (atau laptop) — output hash ditempel manual ke UPDATE:
//   bun scripts/hash-demo-passwords.ts <password-demo>
//   psql "$DATABASE_URL" -c "UPDATE users SET password_hash='<hash>' WHERE email='...';"
// JANGAN commit output script ini; JANGAN pakai password yang sama dengan
// akun pribadi; ganti password demo sebelum final bila perlu.
const pw = process.argv[2] ?? Bun.argv[2]
if (!pw || pw.length < 8) {
  console.error('Pakai: bun scripts/hash-demo-passwords.ts <password-demo-min-8-karakter>')
  process.exit(1)
}
const hash = await Bun.password.hash(pw, { algorithm: 'bcrypt', cost: 10 })
console.log(hash)
console.log('-- Tempel ke: UPDATE users SET password_hash = \'<hash-di-atas>\' WHERE email = \'<email-demo>\';')
