import React from 'react';

interface FeatureErrorBoundaryProps {
  name: string;
  onFailure?: (msg: string) => void;
  children: React.ReactNode;
}

interface FeatureErrorBoundaryState {
  failed: boolean;
}

export class FeatureErrorBoundary extends React.Component<
  FeatureErrorBoundaryProps,
  FeatureErrorBoundaryState
> {
  state: FeatureErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): FeatureErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(): void {
    this.props.onFailure?.(`${this.props.name} switched off cleanly after a runtime issue.`);
  }

  render(): React.ReactNode {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

export default FeatureErrorBoundary;
