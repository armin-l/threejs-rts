// ============================================================
// Three.js RTS Game — A* Grid-Based Pathfinding
// Buildings block paths; units navigate around them on a discrete grid.
// ============================================================

import type { Vector3 } from '../types'

interface PathfinderConfig {
  gridSize: number       // NxNx world-space dimensions (cells)
  cellSize: number       // meters per cell edge
}

/** Public read-only snapshot of navigation state for rendering/UI consumers */
export interface PublicPathGrid {
  get grid(): boolean[][]        // shallow copy each row
  gridSize: number
  cellSize: number
  obstacles: Map<string, Vector3[]>   // building positions mapped to their occupied cells
}

/** Comparable wrapper for priority queue ordering by f-score */
class PriorityNode implements Comparable<PriorityNode> {
  constructor(readonly g:number, readonly h:number, readonly f:number,
              public row:number, public col:number, public parent:PriorityNode|null=null){}
  
  compareTo(other:PriorityNode):number{return this.f-other.f}
}

interface Comparable<T>{compareTo(other:T):number}

const DIRS:[number,number][]=[[0,1],[0,-1],[1,0],[-1,0]]    // cardinal only

function key(r:number,c:number):string{return `${r},${c}`}

function manhattan(a:[number,number],b:[number,number]):number{
  return Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1])
}

// ---- Min-Heap Priority Queue -------------------------------------

class MinHeap<T extends Comparable<T>>{
  private data:T[]=[]
  get size():number{return this.data.length}
  peek():T|undefined{return this.size?this.data[0]:undefined}

  push(item:T){this.data.push(item);this._siftUp(this.data.length-1)}
  pop():T|undefined{if(!this.size)return undefined;const top=this.data[0];this.swap(0,--this.data.length);this.data.pop();this._siftDown();return top}
  contains(t:T):boolean{return this.data.includes(t)}
  remove(t:T):void{const i=this.data.indexOf(t);if(i<0)return;this.swap(i,--this.data.length);this.data.pop();this._siftDownAt(i);this._siftUpAt(i);}

  private _cmp(a:T,b:T):number{return a.compareTo(b)}
  swap(i:number,j:number){[this.data[i],this.data[j]]=[this.data[j],this.data[i]]}
  leftChild(n:number){return 2*n+1}
  private _siftUp(n:number){for(let p=Math.floor((n-1)/2);p>=0&&this._cmp(this.data[n],this.data[p])<0;n=p,p=Math.floor((n-1)/2))this.swap(n,p)}
  private _siftDown(){let n=0;c=this.leftChild(n);while(c<this.size){if(c+1<this.size&&this._cmp(this.data[c+1],this.data[c])<0)c++;if(this._cmp(this.data[c],this.data[n])<0)this.swap(n,c),n=c,c=this.leftChild(n);else break}}
  private _siftDownAt(s:number){let n=s;let c=this.leftChild(n);while(c<this.size){if(c+1<this.size&&this._cmp(this.data[c+1],this.data[c])<0)c++;if(this._cmp(this.data[c],this.data[n])<0)this.swap(n,c),n=c,c=this.leftChild(n);else break}}
}

/** A* pathfinder that works on a walkability grid. Buildings are pre-marked as blocked cells. */
export class AStarPathfinder implements PublicPathGrid {
  readonly config: PathfinderConfig
  /** NxN matrix — false means "blocked by building" */
  grid:boolean[][]        // true = passable, false = blocked
  obstacles: Map<string, Vector3[]>   // id → world-space occupied rect corners
  cachedPaths:Map<string,Vector3[]>=new Map()

  constructor(config: PathfinderConfig) {
    this.config=config
    this.grid=[]
    for(let r=0;r<config.gridSize;r++){
      const row:boolean[]=[]
      for(let c=0;c<config.gridSize;c++)row.push(true)
      this.grid.push(row)
    }
    this.obstacles=new Map()
  }

  get gridSize():number{return this.config.gridSize}
  get cellSize():number{return this.config.cellSize}

  blockCells(obstacleId:string,minR:number,maxR:number,minC:number,maxC:number):void{
    const occupied:Vector3[]=[]
    for(let r=Math.max(0,minR);r<=Math.min(this.grid.length-1,maxR);r++){
      for(let c=Math.max(0,minC);c<=Math.min(this.grid[0].length-1,maxC);c++){
        if(!this.grid[r][c])continue          // already marked
        this.grid[r][c]=false                   // now blocked
        occupied.push({x:c*this.config.cellSize+this.config.cellSize/2,y:0,z:r*this.config.cellSize+this.config.cellSize/2})
      }
    }
    this.obstacles.set(obstacleId,occupied)
  }

  unblockCells(obstacleId:string):void{
    const occ=this.obstacles.get(obstacleId)
    if(!occ)return
    for(const p of occ){
      const col=Math.floor(p.z/this.config.cellSize-0.5)
      const row=Math.floor(p.x/this.config.cellSize-0.5)
      if(row>=0&&row<this.grid.length&&col>=0&&col<this.grid[row]?.length){
        this.grid[row][col]=true
      }
    }
    this.obstacles.delete(obstacleId)
  }

  private _toGrid(pos:Vector3):[number,number]|null{
    const col=Math.round((pos.x-this.config.cellSize*0.5)/this.config.cellSize)
    const row=Math.round((pos.z-this.config.cellSize*0.5)/this.config.cellSize)
    if(row<0||row>=this.grid.length||col<0||col>=this.grid[0]?.length)return null
    return [row,col]
  }

  /** Public snapshot getter — used by gameStore.pathGrid getter */
  get gridSnapshot():boolean[][]{return this.grid.map(r=>[...r])}

  toPublic():PublicPathGrid{
    return Object.freeze({
      get grid(){return this.gridSnapshot},
      gridSize:this.config.gridSize,
      cellSize:this.config.cellSize,
      obstacles:new Map(this.obstacles),
    }) as unknown as PublicPathGrid
  }

  findPath(startW:Vector3,endW:Vector3):Vector3[]{
    const cacheKey=`${startW.x},${startW.y},${startW.z}_${endW.x},${endW.y},${endW.z}`
    const cached=this.cachedPaths.get(cacheKey)
    if(cached?.length>1)return cached

    const s=this._toGrid(startW);if(!s)return[]
    const e=this._toGrid(endW);   if(!e)return[]

    const openSet=new MinHeap<PriorityNode>()
    const cameFrom=new Map<string,PriorityNode|null>()
    const gScore=new Map<string,number>()
    const closedSet=new Set<string>()

    const sn=new PriorityNode(0,manhattan(s,e),manhattan(s,e),s[0],s[1])
    gScore.set(key(sn.row,sn.col),0)
    openSet.push(sn)

    while(openSet.size){
      const cur=openSet.pop()!
      const ck=key(cur.row,cur.col)
      if(ck===key(e[0],e[1]))break           // reached goal
      if(closedSet.has(ck))continue
      closedSet.add(ck)

      for(const[dr,dc]of DIRS){
        const nr=cur.row+dr,nc=cur.col+dc
        const nk=key(nr,nc)
        if(nr<0||nr>=this.grid.length||nc<0||nc>=this.grid[nr].length)continue
        if(!this.grid[nr][nc])continue             // blocked by building
        if(closedSet.has(nk))continue

        const tentativeG=(gScore.get(key(cur.row,cur.col))??Infinity)+1
        const existingG=gScore.get(nk)??Infinity
        if(tentativeG>=existingG)continue         // not better

        const nh=manhattan([nr,nc],[e[0],e[1]])
        let neighbor:PriorityNode|undefined
        const en=cameFrom.get(nk)
        if(en&&en.g!==undefined){
          neighbor=en;neighbor.g=tentativeG;neighbor.h=nh;neighbor.f=tentativeG+nh
        }else{
          neighbor=new PriorityNode(tentativeG,nh,tentativeG+gh,nr,nc,cur)
        }
        cameFrom.set(nk,neighbor)
        gScore.set(nk,tentativeG)
        if(!openSet.contains(neighbor))openSet.push(neighbor)
      }
    }

    // Reconstruct path from end → start via backpointers
    const eKey=key(e[0],e[1])
    const node=cameFrom.get(eKey);if(!node)return[]
    
    const waypoints:Vector3[]=[]
    let n=node
    while(n){waypoints.unshift({x:n.col*this.config.cellSize+this.config.cellSize/2,y:0,z:n.row*this.config.cellSize+this.config.cellSize/2});n=n.parent}
    
    this.cachedPaths.set(cacheKey,waypoints)
    return waypoints
  }
}
