import { Component } from 'react'
import { AccessRefused, ErrorState } from './States.jsx'

// Replaces the whole page after a crash or a refusal (403). The menu stays usable.
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  // Moving to another address, including Back, gives the page a fresh start.
  componentDidUpdate(previous) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return error.kind === 'refused' ? <AccessRefused /> : <ErrorState error={error} />
  }
}
