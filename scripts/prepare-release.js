#!/usr/bin/env node

import fs from 'fs'
import { execSync } from 'child_process'
import readline from 'readline'

function exec(command, options = {}) {
  try {
    return execSync(command, {
      encoding: 'utf8',
      stdio: options.silent ? 'pipe' : 'inherit',
      ...options,
    })
  } catch (error) {
    throw new Error(`Command failed: ${command}\n${error.message}`)
  }
}

function getRepoSlug() {
  try {
    const remoteUrl = exec('git remote get-url origin', {
      silent: true,
    }).trim()
    const match = remoteUrl.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/)
    if (match) return match[1]
  } catch {
    // Fall back to default repo slug when origin is unavailable
  }
  return 'ttcc666/statusline-studio'
}

function askQuestion(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })

  return new Promise(resolve => {
    rl.question(question, answer => {
      rl.close()
      resolve(answer.trim())
    })
  })
}

async function prepareRelease() {
  const version = process.argv[2]

  if (!version || !version.match(/^v?\d+\.\d+\.\d+$/)) {
    console.error('❌ Usage: node scripts/prepare-release.js v1.0.0')
    console.error('   or: npm run release:prepare -- v1.0.0')
    process.exit(1)
  }

  const cleanVersion = version.replace(/^v/, '')
  const tagVersion = version.startsWith('v') ? version : `v${version}`
  const repoSlug = getRepoSlug()

  console.log(`🚀 Preparing release ${tagVersion}...\n`)

  try {
    console.log('🔍 Checking git status...')
    const gitStatus = exec('git status --porcelain', { silent: true })
    if (gitStatus.trim()) {
      console.error(
        '❌ Working directory is not clean. Please commit or stash changes first.'
      )
      console.log('Uncommitted changes:')
      console.log(gitStatus)
      process.exit(1)
    }
    console.log('✅ Working directory is clean')

    console.log('\n🔍 Running pre-release checks...')
    exec('npm run check:all')
    console.log('✅ All checks passed')

    console.log('\n📝 Updating package.json...')
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
    const oldPkgVersion = pkg.version
    pkg.version = cleanVersion
    fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n')
    console.log(`   ${oldPkgVersion} → ${cleanVersion}`)

    console.log('📝 Updating Cargo.toml...')
    const cargoPath = 'src-tauri/Cargo.toml'
    const cargoToml = fs.readFileSync(cargoPath, 'utf8')
    const oldCargoVersion = cargoToml.match(/^version = "([^"]*)"/m)
    const updatedCargo = cargoToml.replace(
      /^version = "[^"]*"/m,
      `version = "${cleanVersion}"`
    )
    fs.writeFileSync(cargoPath, updatedCargo)
    console.log(
      `   ${oldCargoVersion ? oldCargoVersion[1] : 'unknown'} → ${cleanVersion}`
    )

    console.log('📝 Updating tauri.conf.json...')
    const tauriConfigPath = 'src-tauri/tauri.conf.json'
    const tauriConfig = JSON.parse(fs.readFileSync(tauriConfigPath, 'utf8'))
    const oldTauriVersion = tauriConfig.version
    tauriConfig.version = cleanVersion
    fs.writeFileSync(
      tauriConfigPath,
      JSON.stringify(tauriConfig, null, 2) + '\n'
    )
    console.log(`   ${oldTauriVersion} → ${cleanVersion}`)

    console.log('\n📦 Updating lock files...')
    exec('npm install --package-lock-only', { silent: true })
    exec(
      'cargo update --manifest-path src-tauri/Cargo.toml --workspace --offline'
    )
    console.log('✅ Lock files updated')

    console.log('\n🔍 Verifying configurations...')
    if (tauriConfig.bundle?.createUpdaterArtifacts) {
      console.log('✅ Updater artifacts enabled')
    } else {
      console.log(
        'ℹ️  Auto-updater disabled (createUpdaterArtifacts: false); publishing installers only'
      )
    }

    console.log('\n🔍 Running final Rust compilation check...')
    exec('cargo check --manifest-path src-tauri/Cargo.toml --locked')
    console.log('✅ Rust compilation check passed')

    const branch =
      exec('git branch --show-current', { silent: true }).trim() || 'main'
    const stagedDiff = exec('git status --porcelain', { silent: true }).trim()

    console.log(`\n🎉 Successfully prepared release ${tagVersion}!`)
    console.log('\n📋 Git commands to execute:')
    if (stagedDiff) {
      console.log(`   git add .`)
      console.log(`   git commit -m "chore: release ${tagVersion}"`)
    }
    console.log(`   git tag ${tagVersion}`)
    console.log(`   git push origin ${branch} --tags`)

    console.log('\n🚀 After pushing:')
    console.log(
      '   • GitHub Actions will run check:all and build Windows installers (.exe & .msi)'
    )
    console.log(
      `   • A GitHub Release for ${tagVersion} will be published automatically`
    )

    const answer = await askQuestion(
      '\n❓ Would you like me to execute these git commands? (y/N): '
    )

    if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
      console.log('\n⚡ Executing git commands...')

      if (stagedDiff) {
        console.log('📝 Adding changes...')
        exec('git add .')

        console.log('💾 Creating commit...')
        exec(`git commit -m "chore: release ${tagVersion}"`)
      }

      console.log('🏷️  Creating tag...')
      exec(`git tag ${tagVersion}`)

      console.log('📤 Pushing to remote...')
      exec(`git push origin ${branch} --tags`)

      console.log(`\n🎊 Release ${tagVersion} has been triggered!`)
      console.log(
        `📱 Check GitHub Actions: https://github.com/${repoSlug}/actions`
      )
      console.log(
        `📦 Release will appear at: https://github.com/${repoSlug}/releases`
      )
    } else {
      console.log('\n📝 Git commands saved for manual execution.')
      console.log("   Run them when you're ready to release.")
    }
  } catch (error) {
    console.error('\n❌ Pre-release preparation failed:', error.message)
    process.exit(1)
  }
}

prepareRelease()
