import { getGitHubDesktopMenuRoot } from './githubDesktopI18n/locale'

export type GhdMenuItem =
  | {
      id: string
      type: 'menuItem'
      label: string
      enabled: boolean
      visible: boolean
      accelerator: string | null
      accessKey: string | null
    }
  | {
      id: string
      type: 'submenuItem'
      label: string
      enabled: boolean
      visible: boolean
      accessKey: string | null
      menu: GhdMenu
    }
  | {
      id: string
      type: 'separator'
      visible: boolean
    }

export interface GhdMenu {
  id?: string
  type: 'menu'
  items: GhdMenuItem[]
}

export const GHD_MENU_EVENT_BY_ID: Record<string, string> = {
  about: 'show-about',
  preferences: 'show-preferences',
  'new-repository': 'create-repository',
  'add-local-repository': 'add-local-repository',
  'clone-repository': 'clone-repository',
  find: 'find-text',
  'show-changes': 'show-changes',
  'show-history': 'show-history',
  'show-repository-list': 'choose-repository',
  'show-branches-list': 'show-branches',
  'show-worktrees-list': 'show-worktrees',
  'go-to-commit-message': 'go-to-commit-message',
  'toggle-changes-filter': 'toggle-changes-filter',
  pull: 'pull',
  fetch: 'fetch',
  push: 'push',
  'remove-repository': 'remove-repository',
  'view-repository-on-github': 'view-repository-on-github',
  'open-in-shell': 'open-in-shell',
  'open-working-directory': 'open-working-directory',
  'open-external-editor': 'open-external-editor',
  'create-issue-in-repository-on-github': 'create-issue-in-repository-on-github',
  'show-repository-settings': 'show-repository-settings',
  'create-branch': 'create-branch',
  'rename-branch': 'rename-branch',
  'delete-branch': 'delete-branch',
  'discard-all-changes': 'discard-all-changes',
  'stash-all-changes': 'stash-all-changes',
  'update-branch-with-contribution-target-branch': 'update-branch-with-contribution-target-branch',
  'compare-to-branch': 'compare-to-branch',
  'merge-branch': 'merge-branch',
  'squash-and-merge-branch': 'squash-and-merge-branch',
  'rebase-branch': 'rebase-branch',
  'compare-on-github': 'compare-on-github',
  'branch-on-github': 'branch-on-github',
  'preview-pull-request': 'preview-pull-request',
  'create-pull-request': 'open-pull-request'
}

export function buildGitHubDesktopAppMenu(language: string): GhdMenu {
  const dict = getGitHubDesktopMenuRoot(language)
  const tr = (raw: string): string => {
    const clean = raw.replace(/&/g, '')
    return dict[raw] || dict[clean] || clean
  }
  const item = (
    id: string,
    label: string,
    accelerator: string | null = null
  ): GhdMenuItem => ({
    id,
    type: 'menuItem',
    label: tr(label),
    enabled: true,
    visible: true,
    accelerator,
    accessKey: null
  })
  const sep = (id: string): GhdMenuItem => ({ id, type: 'separator', visible: true })
  const submenu = (id: string, label: string, items: GhdMenuItem[]): GhdMenuItem => ({
    id,
    type: 'submenuItem',
    label: tr(label),
    enabled: true,
    visible: true,
    accessKey: null,
    menu: { id, type: 'menu', items }
  })

  return {
    type: 'menu',
    items: [
      submenu('file', '&File', [
        item('new-repository', '&New Repository…', 'CmdOrCtrl+N'),
        sep('file.s1'),
        item('add-local-repository', '&Add Local Repository…', 'CmdOrCtrl+O'),
        item('clone-repository', 'Clo&ne Repository…', 'CmdOrCtrl+Shift+O'),
        sep('file.s2'),
        item('preferences', '&Options…', 'CmdOrCtrl+,')
      ]),
      submenu('edit', '&Edit', [
        item('find', '&Find', 'CmdOrCtrl+F')
      ]),
      submenu('view', '&View', [
        item('show-changes', '&Changes', 'CmdOrCtrl+1'),
        item('show-history', '&History', 'CmdOrCtrl+2'),
        item('show-repository-list', 'Repository &list', 'CmdOrCtrl+T'),
        item('show-branches-list', '&Branches list', 'CmdOrCtrl+B'),
        sep('view.s1'),
        item('go-to-commit-message', 'Go to &Summary', 'CmdOrCtrl+G'),
        item('toggle-changes-filter', 'Show Changes Filter', 'CmdOrCtrl+L')
      ]),
      submenu('repository', '&Repository', [
        item('push', '&Push', 'CmdOrCtrl+P'),
        item('pull', 'P&ull', 'CmdOrCtrl+Shift+P'),
        item('fetch', '&Fetch', 'CmdOrCtrl+Shift+T'),
        sep('repo.s1'),
        item('remove-repository', '&Remove…', 'CmdOrCtrl+Backspace'),
        sep('repo.s2'),
        item('view-repository-on-github', '&View on GitHub', 'CmdOrCtrl+Shift+G'),
        item('open-working-directory', 'Show in &Finder', 'CmdOrCtrl+Shift+F'),
        sep('repo.s3'),
        item('show-repository-settings', 'Repository &Settings…')
      ]),
      submenu('branch', '&Branch', [
        item('create-branch', 'New &Branch…', 'CmdOrCtrl+Shift+N'),
        item('rename-branch', '&Rename…'),
        item('delete-branch', '&Delete…'),
        sep('branch.s1'),
        item('discard-all-changes', 'Discard All Changes…'),
        item('stash-all-changes', 'Stash All Changes…', 'CmdOrCtrl+Shift+S'),
        sep('branch.s2'),
        item('compare-to-branch', 'Compare to Branch', 'CmdOrCtrl+Shift+B'),
        item('merge-branch', 'Merge into Current Branch…', 'CmdOrCtrl+Shift+M'),
        item('rebase-branch', 'Rebase Current Branch…'),
        sep('branch.s3'),
        item('preview-pull-request', 'Preview Pull Request', 'CmdOrCtrl+Alt+P'),
        item('create-pull-request', 'Create Pull Request', 'CmdOrCtrl+R')
      ]),
      submenu('help', '&Help', [
        item('about', '&About GitHub Desktop')
      ])
    ]
  }
}
