#!/usr/bin/env node
// Database tests: builds a throwaway Supabase Postgres in Docker, applies every migration in
// order (each in one transaction, like apply_migration), loads made-up test families and runs
// the pgTAP files in supabase/tests/*.test.sql in parallel. Nothing touches the real project.
//
//   npm run db:test                       everything (about 5 s once the images are pulled; CI runs this)
//   npm run db:test -- economy            only test files whose name contains "economy"
//   npm run db:test -- --keep             leave the database running (prints how to connect)
//   npm run db:test -- --fingerprint      print the schema fingerprint to compare with production
//   npm run db:test -- --extra=a.sql,...  apply more SQL after the migrations (try a draft)
//
// Needs Docker. Images are pinned: keep the Postgres major in step with production
// (`select version()`), bump both now and then.
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const PG_IMAGE = 'supabase/postgres:17.12.0.006'
const AUTH_IMAGE = 'supabase/gotrue:v2.199.0'
const ROOT = resolve(import.meta.dirname, '..')
const MIGRATIONS = 'supabase/migrations'
const TESTS = 'supabase/tests'

const args = process.argv.slice(2)
const keep = args.includes('--keep')
const fingerprint = args.includes('--fingerprint')
// --extra=a.sql,b.sql or --extra a.sql
const extraAt = args.findIndex((a) => a === '--extra' || a.startsWith('--extra='))
const extraValue = extraAt < 0 ? '' : args[extraAt] === '--extra' ? (args[extraAt + 1] ?? '') : args[extraAt].slice(8)
const extra = extraValue.split(',').filter(Boolean)
const filter = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--extra')
const name = `homehubb-dbtest-${process.pid}`
const started = Date.now()
const secs = () => ((Date.now() - started) / 1000).toFixed(1) + ' s'

function run(cmd, argv, { input, allowFail = false } = {}) {
  return new Promise((done, fail) => {
    const p = spawn(cmd, argv, { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('error', fail)
    p.on('close', (code) => {
      if (code !== 0 && !allowFail) fail(new Error(`${cmd} ${argv.join(' ')} → exit ${code}\n${err || out}`))
      else done({ code, out, err })
    })
    p.stdin.end(input ?? '')
  })
}

// psql inside the container, over TCP (the image's first-boot server listens only on a socket).
const psql = (user, extraArgs, opts) =>
  run(
    'docker',
    ['exec', '-i', name, 'psql', '-h', 'localhost', '-U', user, '-d', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...extraArgs],
    opts,
  )
const sqlFiles = (dir) =>
  readdirSync(resolve(ROOT, dir))
    .filter((f) => f.endsWith('.sql'))
    .sort()

async function main() {
  await run('docker', ['version', '--format', '{{.Server.Version}}']).catch(() => {
    throw new Error('Docker is not running. Start it (or use CI, which runs these tests on every PR).')
  })

  await run('docker', [
    'run', '-d', '--rm', '--name', name,
    '--tmpfs', '/var/lib/postgresql/data',
    '-e', 'POSTGRES_PASSWORD=postgres',
    '-v', `${resolve(ROOT, 'supabase')}:/work:ro`,
    PG_IMAGE,
  ]) // prettier-ignore
  for (let i = 0; ; i++) {
    const r = await run('docker', ['exec', name, 'pg_isready', '-q', '-h', 'localhost', '-U', 'postgres'], { allowFail: true })
    if (r.code === 0) break
    if (i > 240) throw new Error('Postgres did not start within 60 s')
    await new Promise((w) => setTimeout(w, 250))
  }
  console.log(`· Postgres up (${secs()})`)

  // Supabase Auth's own migrations make the real auth schema (sessions, MFA factors, …).
  await psql('supabase_admin', ['-c', "alter role supabase_auth_admin with password 'postgres'"])
  await run('docker', [
    'run', '--rm', '--network', `container:${name}`,
    '-e', 'GOTRUE_DB_DRIVER=postgres',
    '-e', 'GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:postgres@localhost:5432/postgres',
    '-e', 'GOTRUE_SITE_URL=http://localhost',
    '-e', 'API_EXTERNAL_URL=http://localhost',
    '-e', `GOTRUE_JWT_SECRET=${'x'.repeat(40)}`, // test-only, never used to sign anything
    AUTH_IMAGE, 'auth', 'migrate',
  ]) // prettier-ignore
  await psql('supabase_admin', ['-f', '/work/tests/_platform.sql'])
  console.log(`· Auth schema + platform settings (${secs()})`)

  const migrations = sqlFiles(MIGRATIONS)
  for (const f of migrations) {
    await psql('postgres', ['-1', '-f', `/work/migrations/${f}`]).catch((e) => {
      throw new Error(`Migration ${f} failed on a fresh database:\n${e.message}`)
    })
  }
  for (const f of extra) {
    await psql('postgres', ['-1'], { input: readFileSync(f, 'utf8') })
  }
  console.log(`· ${migrations.length} migrations applied${extra.length ? ` + ${extra.length} extra` : ''} (${secs()})`)

  if (fingerprint) {
    const { out } = await psql('postgres', ['-tA', '-F', ' ', '-f', '/work/tests/fingerprint.sql'])
    console.log('\nSchema fingerprint (compare with production):\n' + out)
  }

  await psql('supabase_admin', ['-f', '/work/tests/_seed.sql'])
  console.log(`· Test families loaded (${secs()})`)

  const tests = sqlFiles(TESTS).filter((f) => f.endsWith('.test.sql') && (!filter || f.includes(filter)))
  if (!tests.length) throw new Error(filter ? `No test files match "${filter}"` : `No ${TESTS}/*.test.sql files`)
  const results = await Promise.all(
    tests.map(async (f) => {
      const r = await psql('postgres', ['-tA', '-f', `/work/tests/${f}`], { allowFail: true })
      const lines = (r.out + r.err).split('\n')
      const failed = lines.filter((l) => /^not ok\b/.test(l))
      const passed = lines.filter((l) => /^ok\b/.test(l)).length
      const plan = /^1\.\.(\d+)/m.exec(r.out)?.[1]
      const problems = []
      if (r.code !== 0) problems.push(r.err.trim() || `psql exit ${r.code}`)
      if (failed.length) {
        // show each failure with pgTAP's diagnostics (the "#" lines after it)
        for (let i = 0; i < lines.length; i++) {
          if (!/^not ok\b/.test(lines[i])) continue
          problems.push(lines[i])
          for (let j = i + 1; j < lines.length && lines[j].startsWith('#'); j++) problems.push('  ' + lines[j])
        }
      }
      if (r.code === 0 && plan && Number(plan) !== passed + failed.length)
        problems.push(`planned ${plan} tests, ran ${passed + failed.length}`)
      if (r.code === 0 && !plan) problems.push('no plan(): wrap the file in begin; select plan(n); … finish(); rollback;')
      return { f, passed, problems }
    }),
  )

  let bad = 0
  for (const { f, passed, problems } of results) {
    if (problems.length) {
      bad++
      console.log(`✗ ${f}\n    ${problems.join('\n    ')}`)
    } else console.log(`✓ ${f} (${passed})`)
  }
  const total = results.reduce((n, r) => n + r.passed, 0)
  if (bad) throw new Error(`${bad} of ${results.length} test files failed`)
  console.log(`✓ ${total} database tests in ${results.length} files passed (${secs()})`)
}

// Ctrl+C: don't leave the database running
process.on('SIGINT', () => {
  spawn('docker', ['rm', '-f', name], { stdio: 'ignore' }).on('close', () => process.exit(130))
})

let failed = false
try {
  await main()
} catch (e) {
  failed = true
  console.error(`✗ ${e.message}`)
} finally {
  if (keep) {
    console.log(`\nDatabase kept: docker exec -it ${name} psql -h localhost -U postgres\nStop it: docker rm -f ${name}`)
  } else {
    await run('docker', ['rm', '-f', name], { allowFail: true })
  }
}
process.exit(failed ? 1 : 0)
