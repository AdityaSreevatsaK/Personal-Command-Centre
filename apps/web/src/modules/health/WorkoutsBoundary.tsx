// A fault in Workouts stays inside Workouts: the rest of the app goes on, and so do the saves, which
// do not depend on what is drawn. `instead` is shown in its place, or nothing.
import React from 'react';
export class WorkoutsBoundary extends React.Component<{children:React.ReactNode;instead?:(again:()=>void)=>React.ReactNode},{failed:boolean}>{
 override state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 override render(){return this.state.failed?this.props.instead?.(()=>this.setState({failed:false}))??null:this.props.children;}
}
