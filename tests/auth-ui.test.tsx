import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Zap } from 'lucide-react'
import { ToastProvider } from '@/components/ui/toaster'
import { EmptyState } from '@/components/ui/empty-state'
import { LoginPage } from '@/pages/auth/LoginPage'

describe('UI Components', () => {
  it('renders Google Sign-In button on LoginPage', () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <LoginPage />
        </ToastProvider>
      </MemoryRouter>,
    )
    expect(screen.getByText('Sign in to SocialFlow')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /continue with google/i }),
    ).toBeInTheDocument()
  })

  it('renders EmptyState title and description', () => {
    render(
      <EmptyState
        icon={Zap}
        title="No automations yet"
        description="Create your first automation rule."
      />,
    )
    expect(screen.getByText('No automations yet')).toBeInTheDocument()
    expect(screen.getByText('Create your first automation rule.')).toBeInTheDocument()
  })
})
