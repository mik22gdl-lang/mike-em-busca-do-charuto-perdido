// --- GAME SETUP ---
const canvas = document.getElementById('gameCanvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 800;

const SCREEN_WIDTH = isMobile ? 720 : 1024;
const SCREEN_HEIGHT = isMobile ? 1280 : 1024;

if (isMobile) {
    canvas.classList.add('mobile');
}
canvas.width = SCREEN_WIDTH;
canvas.height = SCREEN_HEIGHT;

const TILE_SIZE = 64;
const WORLD_WIDTH_TILES = 100;
const WORLD_HEIGHT_TILES = 100;
const WORLD_WIDTH = TILE_SIZE * WORLD_WIDTH_TILES;
const WORLD_HEIGHT = TILE_SIZE * WORLD_HEIGHT_TILES;


// --- GAME STATE ---
type GameState = 'menu' | 'playing' | 'gameOver' | 'levelTransition';
let gameState: GameState = 'menu';
let isMapView = false;
let isShopOpen = false;
let isPaused = false;
let pauseMenuState: 'exit_confirm' | 'new_game_confirm' | 'none' = 'none';
let level = 1;

// Saved game state
interface SavedPlayerData {
    maxHealth: number;
    health: number;
    lives: number;
    coins: number;
    hasGanjaCompass: boolean;
    hasCoinDoubler: boolean;
}
let savedGameState: { playerData: SavedPlayerData, level: number } | null = null;


let player: Player;
let camera: Camera;
let world: World;
let menuWorld: World; // Separate world for the menu screen
let menuCamera: Camera;
let menuParticles: Particle[] = [];
let transitionAlpha = 0;
let transitionDirection: 'in' | 'out' | 'none' = 'none';

let enemies: (SlimeFollower | SlimeShooter)[] = [];
let projectiles: Projectile[] = [];
let enemyProjectiles: EnemyProjectile[] = [];
let particles: Particle[] = [];
let collectibles: Collectible[] = [];
let tioSornas: Companion | null = null;
const keys: { [key: string]: boolean } = {};
let frameCount = 0;
let charutoPerdido: { x: number, y: number, width: number, height: number } | null = null;

// UI State
let mapOpenProgress = 0;
let shopOpenProgress = 0;
interface UiAnimation { text: string; x: number; y: number; life: number; maxLife: number; }
let uiAnimations: UiAnimation[] = [];

// --- BUTTON DEFINITIONS ---
const createButton = (x: number, y: number, width: number, height: number) => ({ x, y, width, height, isHovered: false });

const continueButton = createButton(SCREEN_WIDTH / 2 - 150, SCREEN_HEIGHT / 2 + 50, 300, 70);
const newGameButton = createButton(SCREEN_WIDTH / 2 - 150, SCREEN_HEIGHT / 2 + 140, 300, 70);
const startButton = createButton(SCREEN_WIDTH / 2 - 150, SCREEN_HEIGHT / 2 + 100, 300, 80);

const exitButton = createButton(20, 110, 80, 40);
const confirmExitButton = createButton(SCREEN_WIDTH / 2 - 170, SCREEN_HEIGHT / 2 + 20, 150, 50);
const cancelExitButton = createButton(SCREEN_WIDTH / 2 + 20, SCREEN_HEIGHT / 2 + 20, 150, 50);

const backButton = createButton(SCREEN_WIDTH / 2 - 75, 0, 150, 50);
const buyHeartButton = createButton(SCREEN_WIDTH / 2 - 125, 0, 250, 70);
const buyCompassButton = createButton(SCREEN_WIDTH / 2 - 125, 0, 250, 70);
const buySornasButton = createButton(SCREEN_WIDTH / 2 - 125, 0, 250, 70);
const buyDoublerButton = createButton(SCREEN_WIDTH / 2 - 125, 0, 250, 70);

// Touch Controls
let moveVector = { x: 0, y: 0 };
let aimVector = { x: 0, y: 0 };
let moveStick = {
    active: false,
    touchId: -1,
    baseX: 120,
    baseY: SCREEN_HEIGHT - 150,
    radius: 75,
    knobX: 120,
    knobY: SCREEN_HEIGHT - 150,
    knobRadius: 40,
};
let aimStick = {
    active: false,
    touchId: -1,
    baseX: SCREEN_WIDTH - 150,
    baseY: SCREEN_HEIGHT - 150,
    radius: 75,
    knobX: SCREEN_WIDTH - 150,
    knobY: SCREEN_HEIGHT - 150,
    knobRadius: 40,
};

const mobileMapButton = { x: 20, y: 150, width: 60, height: 60, name: 'map' };
const mobileShopButton = { x: 20, y: 220, width: 60, height: 60, name: 'shop' };


// --- SOUND MANAGER ---
class SoundManager {
    private audioContext: AudioContext | null = null;
    private isInitialized = false;

    init() {
        if (this.isInitialized) return;
        try {
             this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
             this.isInitialized = true;
        } catch (e) {
            console.error("Web Audio API is not supported in this browser");
        }
    }

    private playSound(type: 'sine' | 'square' | 'sawtooth' | 'triangle', freq: number, duration: number, volume: number = 0.5) {
        if (!this.audioContext) return;
        const oscillator = this.audioContext.createOscillator();
        const gainNode = this.audioContext.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(this.audioContext.destination);

        oscillator.type = type;
        oscillator.frequency.setValueAtTime(freq, this.audioContext.currentTime);
        gainNode.gain.setValueAtTime(volume, this.audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, this.audioContext.currentTime + duration);
        oscillator.start(this.audioContext.currentTime);
        oscillator.stop(this.audioContext.currentTime + duration);
    }

    play(soundName: 'shoot' | 'hit' | 'enemyHit' | 'pickup' | 'levelComplete' | 'purchase' | 'purchaseFailed' | 'questUpdate') {
        if (!this.audioContext) return;
        switch(soundName) {
            case 'shoot':
                this.playSound('triangle', 880, 0.1, 0.2);
                break;
            case 'hit':
                this.playSound('sawtooth', 160, 0.3, 0.4);
                break;
            case 'enemyHit':
                this.playSound('square', 440, 0.15, 0.2);
                break;
            case 'pickup':
                this.playSound('sine', 660, 0.1);
                setTimeout(() => this.playSound('sine', 880, 0.1), 100);
                break;
            case 'levelComplete':
                this.playSound('sine', 523, 0.15); // C5
                setTimeout(() => this.playSound('sine', 659, 0.15), 150); // E5
                setTimeout(() => this.playSound('sine', 783, 0.2), 300); // G5
                break;
            case 'purchase':
                this.playSound('sine', 987, 0.05, 0.3); // B5
                setTimeout(() => this.playSound('sine', 1318, 0.1, 0.3), 50); // E6
                break;
            case 'purchaseFailed':
                 this.playSound('sawtooth', 80, 0.2, 0.3);
                 break;
            case 'questUpdate':
                this.playSound('sine', 440, 0.1, 0.3);
                setTimeout(() => this.playSound('sine', 660, 0.1, 0.3), 100);
                setTimeout(() => this.playSound('sine', 880, 0.2, 0.3), 200);
                break;
        }
    }
}
const soundManager = new SoundManager();


// --- TILE DEFINITIONS ---
enum TileType {
    GRASS,
    SAND,
    TREE,
    ROCK,
}

const TILE_COLORS: { [key in TileType]: {base: string, detail: string} } = {
    [TileType.GRASS]: { base: '#34a0a4', detail: '#2a8d8f' },
    [TileType.SAND]: { base: '#e9c46a', detail: '#d4b261' },
    [TileType.TREE]: { base: '#287271', detail: '#1f5958' },
    [TileType.ROCK]: { base: '#8d99ae', detail: '#768193' },
};


// --- GRAPHICS HELPER FUNCTIONS ---

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, color: string) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    const topCurveHeight = height * 0.3;
    ctx.moveTo(x + width / 2, y + topCurveHeight);
    // top left curve
    ctx.bezierCurveTo(x, y, x, y + height / 2, x, y + height / 2);
    // bottom left curve
    ctx.bezierCurveTo(x, y + (height + topCurveHeight) / 2, x + width / 2, y + (height + topCurveHeight) / 2, x + width / 2, y + height);
    // bottom right curve
    ctx.bezierCurveTo(x + width / 2, y + (height + topCurveHeight) / 2, x + width, y + (height + topCurveHeight) / 2, x + width, y + height / 2);
    // top right curve
    ctx.bezierCurveTo(x + width, y + height / 2, x + width, y, x + width / 2, y + topCurveHeight);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function drawGanjaLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
    ctx.save();
    ctx.fillStyle = '#4a7c59'; // Dark green
    ctx.strokeStyle = '#2f4f4f'; // Darker green
    ctx.lineWidth = size / 10;
    ctx.translate(x, y);

    const lobes = [0, -Math.PI / 4, Math.PI / 4, -Math.PI / 2, Math.PI / 2];
    const lobeSizes = [1, 0.8, 0.8, 0.6, 0.6];

    lobes.forEach((angle, index) => {
        ctx.save();
        ctx.rotate(angle);
        const lobeLength = size * lobeSizes[index];
        const lobeWidth = size * 0.2 * lobeSizes[index];
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(lobeWidth, -lobeLength / 2, 0, -lobeLength);
        ctx.quadraticCurveTo(-lobeWidth, -lobeLength / 2, 0, 0);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    });

    ctx.restore();
}

function drawSornasIcon(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
    ctx.save();
    ctx.translate(x, y);
    // Body
    ctx.fillStyle = '#457b9d';
    ctx.fillRect(-size * 0.4, -size * 0.2, size * 0.8, size * 0.6);
    // Head
    ctx.fillStyle = '#c19a6b';
    ctx.fillRect(-size*0.25, -size * 0.5, size*0.5, size*0.5);
    ctx.restore();
}

function drawCoinDoublerIcon(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
    ctx.save();
    ctx.translate(x, y);

    // Coin
    ctx.fillStyle = '#ffd700';
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fca311';
    ctx.lineWidth = size * 0.1;
    ctx.stroke();

    // Text "x2"
    ctx.fillStyle = 'black';
    ctx.font = `bold ${size * 0.6}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('x2', 0, size * 0.05);

    ctx.restore();
}

function drawCharutoPerdido(ctx: CanvasRenderingContext2D, camera: Camera) {
    if (!charutoPerdido) return;

    const screenX = charutoPerdido.x - camera.x;
    const screenY = charutoPerdido.y - camera.y + Math.sin(frameCount * 0.05) * 6; // Bobbing effect

    ctx.save();
    
    // Pulsing glow effect
    ctx.globalAlpha = 0.6 + Math.sin(frameCount * 0.1) * 0.3;
    ctx.fillStyle = '#ffc300'; // Yellow glow
    ctx.shadowColor = '#ffc300';
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.ellipse(screenX + charutoPerdido.width / 2, screenY + charutoPerdido.height / 2, charutoPerdido.width * 0.8, charutoPerdido.height * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1.0;

    // Translate and rotate for the cigar itself
    ctx.translate(screenX, screenY);
    ctx.rotate(0.2); 

    // Main body
    ctx.fillStyle = '#8B4513'; // SaddleBrown
    ctx.fillRect(0, 0, charutoPerdido.width, charutoPerdido.height);

    // Tip
    ctx.fillStyle = '#D2B48C'; // Tan
    ctx.fillRect(0, 0, 5, charutoPerdido.height);
    
    // Band
    ctx.fillStyle = '#FFD700'; // Gold
    ctx.fillRect(charutoPerdido.width * 0.7, 0, 5, charutoPerdido.height);
    ctx.strokeStyle = '#DAA520'; // Goldenrod for border
    ctx.lineWidth = 1;
    ctx.strokeRect(charutoPerdido.width * 0.7, 0, 5, charutoPerdido.height);

    ctx.restore();
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number) {
    // Trunk
    ctx.fillStyle = '#5c4033';
    ctx.fillRect(x + TILE_SIZE * 0.4, y + TILE_SIZE * 0.5, TILE_SIZE * 0.2, TILE_SIZE * 0.5);
    // Leaves
    const colors = ['#287271', '#1f5958', '#34a0a4'];
    for (let i = 0; i < 3; i++) {
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        ctx.arc(x + TILE_SIZE / 2 + (Math.random() - 0.5) * 20, y + TILE_SIZE / 2 - 15 + (Math.random() - 0.5) * 15, TILE_SIZE * 0.4, 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const baseColor = '#8d99ae';
    const shadowColor = '#768193';
    const highlightColor = '#edf2f4';

    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.moveTo(x + TILE_SIZE * 0.2, y + TILE_SIZE * 0.2);
    ctx.lineTo(x + TILE_SIZE * 0.8, y + TILE_SIZE * 0.3);
    ctx.lineTo(x + TILE_SIZE * 0.9, y + TILE_SIZE * 0.8);
    ctx.lineTo(x + TILE_SIZE * 0.3, y + TILE_SIZE * 0.9);
    ctx.closePath();
    ctx.fill();

    // Shadow
    ctx.fillStyle = shadowColor;
    ctx.beginPath();
    ctx.moveTo(x + TILE_SIZE * 0.3, y + TILE_SIZE * 0.9);
    ctx.lineTo(x + TILE_SIZE * 0.9, y + TILE_SIZE * 0.8);
    ctx.lineTo(x + TILE_SIZE * 0.8, y + TILE_SIZE * 0.95);
    ctx.closePath();
    ctx.fill();

    // Highlight
    ctx.fillStyle = highlightColor;
    ctx.beginPath();
    ctx.moveTo(x + TILE_SIZE * 0.2, y + TILE_SIZE * 0.2);
    ctx.lineTo(x + TILE_SIZE * 0.8, y + TILE_SIZE * 0.3);
    ctx.lineTo(x + TILE_SIZE * 0.7, y + TILE_SIZE * 0.2);
    ctx.closePath();
    ctx.fill();
}

function drawGrass(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const colors = TILE_COLORS[TileType.GRASS];
    ctx.fillStyle = colors.base;
    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
    
    // Blades
    ctx.strokeStyle = colors.detail;
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 15; i++) {
        const startX = x + Math.random() * TILE_SIZE;
        const startY = y + Math.random() * TILE_SIZE;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(startX + (Math.random() - 0.5) * 4, startY - 5 - Math.random() * 5);
        ctx.stroke();
    }
}

function drawSand(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const colors = TILE_COLORS[TileType.SAND];
    ctx.fillStyle = colors.base;
    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
    
    // Ripples
    ctx.strokeStyle = colors.detail;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(x, y + Math.random() * TILE_SIZE);
        ctx.bezierCurveTo(
            x + TILE_SIZE * 0.33, y + Math.random() * TILE_SIZE,
            x + TILE_SIZE * 0.66, y + Math.random() * TILE_SIZE,
            x + TILE_SIZE, y + Math.random() * TILE_SIZE
        );
        ctx.stroke();
    }
    ctx.globalAlpha = 1.0;
}


// --- CORE CLASSES ---

class Camera {
    x: number;
    y: number;
    width: number;
    height: number;

    constructor() {
        this.x = 0;
        this.y = 0;
        this.width = SCREEN_WIDTH;
        this.height = SCREEN_HEIGHT;
    }

    update(player: Player) {
        this.x = player.x + player.width / 2 - this.width / 2;
        this.y = player.y + player.height / 2 - this.height / 2;
        this.x = Math.max(0, Math.min(this.x, WORLD_WIDTH - this.width));
        this.y = Math.max(0, Math.min(this.y, WORLD_HEIGHT - this.height));
    }

    pan(speedX: number, speedY: number) {
        this.x += speedX;
        this.y += speedY;
        this.x = Math.max(0, Math.min(this.x, WORLD_WIDTH - this.width));
        this.y = Math.max(0, Math.min(this.y, WORLD_HEIGHT - this.height));
    }
}

class World {
    grid: TileType[][];
    fog: boolean[][];

    constructor() {
        this.grid = [];
        this.fog = [];
        this.generate();
    }
    
    isSolid(tileX: number, tileY: number) {
        if (tileX < 0 || tileX >= WORLD_WIDTH_TILES || tileY < 0 || tileY >= WORLD_HEIGHT_TILES) return true;
        const tile = this.grid[tileY][tileX];
        return tile === TileType.TREE || tile === TileType.ROCK;
    }

    generate() {
        for (let y = 0; y < WORLD_HEIGHT_TILES; y++) {
            this.grid[y] = []; this.fog[y] = [];
            for (let x = 0; x < WORLD_WIDTH_TILES; x++) {
                this.grid[y][x] = TileType.GRASS;
                this.fog[y][x] = true;
            }
        }
        
        let pathX = Math.floor(WORLD_WIDTH_TILES / 2);
        for(let y = WORLD_HEIGHT_TILES - 1; y >= 0; y--) {
            const width = 2 + Math.floor(Math.random() * 2);
            for (let i = -width; i <= width; i++) {
                if (pathX + i >= 0 && pathX + i < WORLD_WIDTH_TILES) this.grid[y][pathX + i] = TileType.SAND;
            }
            pathX += Math.floor(Math.random() * 3) - 1;
            pathX = Math.max(width, Math.min(pathX, WORLD_WIDTH_TILES - 1 - width));
        }

        const sceneryCount = 300;
        for (let i = 0; i < sceneryCount; i++) {
            const x = Math.floor(Math.random() * WORLD_WIDTH_TILES);
            const y = Math.floor(Math.random() * WORLD_HEIGHT_TILES);
            if (this.grid[y][x] === TileType.GRASS) {
                const type = Math.random() > 0.3 ? TileType.TREE : TileType.ROCK;
                 for(let dy = -1; dy <= 1; dy++) {
                    for(let dx = -1; dx <= 1; dx++) {
                         if (Math.random() > 0.4 && this.grid[y+dy]?.[x+dx] === TileType.GRASS) {
                            this.grid[y+dy][x+dx] = type;
                        }
                    }
                }
            }
        }
    }

    draw(ctx: CanvasRenderingContext2D, camera: Camera, showFog: boolean = true) {
        const startCol = Math.floor(camera.x / TILE_SIZE);
        const endCol = Math.min(startCol + (camera.width / TILE_SIZE) + 2, WORLD_WIDTH_TILES);
        const startRow = Math.floor(camera.y / TILE_SIZE);
        const endRow = Math.min(startRow + (camera.height / TILE_SIZE) + 2, WORLD_HEIGHT_TILES);

        for (let y = startRow; y < endRow; y++) {
            for (let x = startCol; x < endCol; x++) {
                const screenX = Math.floor(x * TILE_SIZE - camera.x);
                const screenY = Math.floor(y * TILE_SIZE - camera.y);
                if (showFog && this.fog[y]?.[x]) {
                    ctx.fillStyle = '#111';
                    ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
                } else {
                    const tileType = this.grid[y]?.[x];
                    switch (tileType) {
                        case TileType.GRASS:
                            drawGrass(ctx, screenX, screenY);
                            break;
                        case TileType.SAND:
                            drawSand(ctx, screenX, screenY);
                            break;
                        case TileType.TREE:
                            drawGrass(ctx, screenX, screenY);
                            drawTree(ctx, screenX, screenY);
                            break;
                        case TileType.ROCK:
                            drawGrass(ctx, screenX, screenY);
                            drawRock(ctx, screenX, screenY);
                            break;
                        default:
                            ctx.fillStyle = '#333';
                            ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
                    }
                }
            }
        }
    }
}


// --- ENTITY CLASSES ---

class Player {
    x: number; y: number; width: number; height: number; speed: number; color: string;
    dx: number; dy: number; lastDirection: { x: number; y: number; };
    health: number; maxHealth: number; lives: number;
    lastShotTime: number; shootCooldown: number; isInvincible: boolean; invincibleTimer: number;
    revealRadius: number;
    coins: number;
    hasGanjaCompass: boolean;
    hasTioSornasForLevel: boolean;
    hasCoinDoubler: boolean;

    constructor(x: number, y: number) {
        this.x = x; this.y = y; this.width = 32; this.height = 48; this.speed = 4;
        this.color = '#e63946'; this.dx = 0; this.dy = 0; this.lastDirection = { x: 0, y: -1 };
        this.maxHealth = 3; this.health = this.maxHealth; this.lives = 3;
        this.lastShotTime = 0; this.shootCooldown = 300; this.isInvincible = false;
        this.invincibleTimer = 0; this.revealRadius = 5;
        this.coins = 0;
        this.hasGanjaCompass = false;
        this.hasTioSornasForLevel = false;
        this.hasCoinDoubler = false;
    }

    update() {
        if (this.isInvincible) {
            this.invincibleTimer--;
            if (this.invincibleTimer <= 0) this.isInvincible = false;
        }

        this.dx = 0; this.dy = 0;
        // Keyboard controls
        if (keys['8']) this.dy = -1;
        if (keys['5']) this.dy = 1;
        if (keys['4']) this.dx = -1;
        if (keys['6']) this.dx = 1;
        
        // Mobile move stick controls
        if (isMobile && (moveVector.x !== 0 || moveVector.y !== 0)) {
            this.dx = moveVector.x;
            this.dy = moveVector.y;
        }

        // Update aiming direction
        if (isMobile && (aimVector.x !== 0 || aimVector.y !== 0)) {
            const magnitude = Math.sqrt(aimVector.x * aimVector.x + aimVector.y * aimVector.y);
            if (magnitude > 0) {
                // The vector from the stick isn't normalized, so we normalize it here for direction
                const normX = (aimVector.x / magnitude);
                const normY = (aimVector.y / magnitude);
                this.lastDirection = { x: normX, y: normY };
            }
        } else if (this.dx !== 0 || this.dy !== 0) {
            // Fallback to movement direction for keyboard or when not aiming on mobile
            const magnitude = Math.sqrt(this.dx * this.dx + this.dy * this.dy);
            if (magnitude > 0) {
                 this.lastDirection = { x: this.dx / magnitude, y: this.dy / magnitude };
            }
        }

        const magnitude = Math.sqrt(this.dx * this.dx + this.dy * this.dy);
        if (magnitude > 0) {
            const moveX = (this.dx / magnitude) * this.speed;
            const moveY = (this.dy / magnitude) * this.speed;
            if (!this.checkCollision(this.x + moveX, this.y)) this.x += moveX;
            if (!this.checkCollision(this.x, this.y + moveY)) this.y += moveY;
        }
        
        this.x = Math.max(0, Math.min(this.x, WORLD_WIDTH - this.width));
        this.y = Math.max(0, Math.min(this.y, WORLD_HEIGHT - this.height));

        this.updateFogOfWar();
    }
    
    updateFogOfWar() {
        const playerTileX = Math.floor((this.x + this.width / 2) / TILE_SIZE);
        const playerTileY = Math.floor((this.y + this.height / 2) / TILE_SIZE);

        for (let y = -this.revealRadius; y <= this.revealRadius; y++) {
            for (let x = -this.revealRadius; x <= this.revealRadius; x++) {
                if (Math.sqrt(x*x + y*y) < this.revealRadius) {
                    const tileY = playerTileY + y; const tileX = playerTileX + x;
                    if (tileY >= 0 && tileY < WORLD_HEIGHT_TILES && tileX >= 0 && tileX < WORLD_WIDTH_TILES) {
                        world.fog[tileY][tileX] = false;
                    }
                }
            }
        }
    }

    takeDamage(amount: number) {
        if (this.isInvincible) return;
        this.health -= amount;
        soundManager.play('hit');
        this.isInvincible = true; this.invincibleTimer = 60;
        if (this.health <= 0) {
            this.lives--;
            if (this.lives <= 0) {
                this.health = 0; 
                gameState = 'gameOver';
                savedGameState = null; // Delete save on game over
                setTimeout(() => { 
                    transitionDirection = 'in';
                    setTimeout(() => {
                        initMenu();
                        transitionDirection = 'out';
                    }, 1000)
                }, 3000);
            } else {
                this.health = this.maxHealth;
                this.x = WORLD_WIDTH / 2; this.y = WORLD_HEIGHT - 200; // Respawn
            }
        }
    }

    checkCollision(nextX: number, nextY: number): boolean {
        const checkPoints = [ {x: nextX, y: nextY}, {x: nextX + this.width, y: nextY}, {x: nextX, y: nextY + this.height}, {x: nextX + this.width, y: nextY + this.height} ];
        for (const point of checkPoints) {
            if (world.isSolid(Math.floor(point.x / TILE_SIZE), Math.floor(point.y / TILE_SIZE))) return true;
        }
        return false;
    }

    draw(ctx: CanvasRenderingContext2D, camera: Camera | null = null, isStatic: boolean = false) {
        if (this.isInvincible && Math.floor(this.invincibleTimer / 6) % 2 === 0) return;
        
        let screenX, screenY;
        if (isStatic || !camera) {
             screenX = this.x; screenY = this.y;
        } else {
            screenX = Math.floor(this.x - camera.x); screenY = Math.floor(this.y - camera.y);
        }

        ctx.save();
        
        // Translate to player's logical center for rotation
        ctx.translate(screenX + this.width / 2, screenY + this.height / 2);

        // Calculate rotation angle. Add PI/2 because default sprite faces "up" (-Y)
        const angle = Math.atan2(this.lastDirection.y, this.lastDirection.x) + Math.PI / 2;
        ctx.rotate(angle);

        const isMoving = this.dx !== 0 || this.dy !== 0;
        const animFrame = Math.floor(frameCount / 8) % 2;
        const bob = isMoving ? 0 : Math.sin(frameCount * 0.1) * 2;
        
        // All coordinates are now relative to the player's center (0, 0)
        const halfWidth = this.width / 2;
        const halfHeight = this.height / 2;
        
        // Legs
        const legWidth = 8;
        const legHeight = 20;
        const legY = halfHeight - legHeight; // Start legs where the body ends
        ctx.fillStyle = '#333';
        if (isMoving && animFrame === 0) {
            ctx.fillRect(-halfWidth + 4, legY, legWidth, legHeight);
            ctx.fillRect(halfWidth - 12, legY, legWidth, legHeight - 5);
        } else if (isMoving && animFrame === 1) {
            ctx.fillRect(-halfWidth + 4, legY, legWidth, legHeight - 5);
            ctx.fillRect(halfWidth - 12, legY, legWidth, legHeight);
        } else { // Idle
            ctx.fillRect(-halfWidth + 4, legY, legWidth, legHeight);
            ctx.fillRect(halfWidth - 12, legY, legWidth, legHeight);
        }

        // Body
        ctx.fillStyle = this.color; 
        ctx.fillRect(-halfWidth, -halfHeight + 10 + bob, this.width, this.height - 20);
        
        // Head
        ctx.fillStyle = '#f1c27d'; 
        const headWidth = 20;
        const headHeight = 20;
        ctx.fillRect(-headWidth / 2, -halfHeight + bob, headWidth, headHeight);

        // Eyes (now always look forward relative to the rotated body)
        ctx.fillStyle = '#fff';
        const eyeY = -halfHeight + 8 + bob;
        ctx.fillRect(-6, eyeY, 4, 4); // Left eye
        ctx.fillRect(2, eyeY, 4, 4);  // Right eye
        
        ctx.fillStyle = '#000';
        ctx.fillRect(-5, eyeY + 1, 2, 2); // Left pupil
        ctx.fillRect(3, eyeY + 1, 2, 2);  // Right pupil

        ctx.restore();
    }
    
    shoot() {
        const now = Date.now();
        if (now - this.lastShotTime < this.shootCooldown) return;
        this.lastShotTime = now;
        soundManager.play('shoot');
        const projectileX = this.x + this.width / 2; const projectileY = this.y + this.height / 2;
        const dir = this.lastDirection;
        projectiles.push(new Projectile(projectileX, projectileY, dir.x * 12, dir.y * 12));
    }
}

class Companion {
    x: number; y: number; width: number; height: number; speed: number; color: string;
    dx: number; dy: number; lastDirection: { x: number; y: number; };
    health: number; maxHealth: number;
    lastShotTime: number; shootCooldown: number;
    detectionRadius: number;
    followDistance: number;

    constructor(x: number, y: number) {
        this.x = x; this.y = y; this.width = 32; this.height = 48; this.speed = 3.5;
        this.color = '#457b9d'; // A nice blue
        this.dx = 0; this.dy = 0; this.lastDirection = { x: 0, y: -1 };
        this.maxHealth = 5; this.health = this.maxHealth;
        this.lastShotTime = 0; this.shootCooldown = 500; // Slower than player
        this.detectionRadius = 450;
        this.followDistance = 80;
    }

    update() {
        // --- Movement Logic ---
        const playerCenterX = player.x + player.width / 2;
        const playerCenterY = player.y + player.height / 2;
        const dxToPlayer = playerCenterX - this.x;
        const dyToPlayer = playerCenterY - this.y;
        const distToPlayer = Math.sqrt(dxToPlayer * dxToPlayer + dyToPlayer * dyToPlayer);
        
        if (distToPlayer > this.followDistance) {
            this.dx = (dxToPlayer / distToPlayer) * this.speed;
            this.dy = (dyToPlayer / distToPlayer) * this.speed;
            if (!this.checkCollision(this.x + this.dx, this.y)) this.x += this.dx;
            if (!this.checkCollision(this.x, this.y + this.dy)) this.y += this.dy;
        } else {
            this.dx = 0;
            this.dy = 0;
        }

        // --- Combat Logic ---
        let nearestEnemy: Enemy | null = null;
        let min_dist_sq = this.detectionRadius * this.detectionRadius;

        for (const enemy of enemies) {
            const dx = enemy.x - this.x;
            const dy = enemy.y - this.y;
            const dist_sq = dx * dx + dy * dy;
            if (dist_sq < min_dist_sq) {
                min_dist_sq = dist_sq;
                nearestEnemy = enemy;
            }
        }

        if (nearestEnemy) {
            const dxToEnemy = nearestEnemy.x - this.x;
            const dyToEnemy = nearestEnemy.y - this.y;
            const distToEnemy = Math.sqrt(dxToEnemy * dxToEnemy + dyToEnemy * dyToEnemy);
            
            if (distToEnemy > 0) {
                this.lastDirection = { x: dxToEnemy / distToEnemy, y: dyToEnemy / distToEnemy };
                this.shoot();
            }
        } else {
            // If no enemies, face same direction as player or movement
            if (distToPlayer > 1) {
                this.lastDirection = { x: dxToPlayer / distToPlayer, y: dyToPlayer / distToPlayer };
            }
        }
    }

    takeDamage(amount: number) {
        this.health -= amount;
        soundManager.play('hit');
        if (this.health <= 0) {
            for (let k = 0; k < 20; k++) {
                particles.push(new Particle(this.x, this.y, this.color));
            }
            tioSornas = null;
        }
    }

    checkCollision(nextX: number, nextY: number): boolean {
        const checkPoints = [ {x: nextX, y: nextY}, {x: nextX + this.width, y: nextY}, {x: nextX, y: nextY + this.height}, {x: nextX + this.width, y: nextY + this.height} ];
        for (const point of checkPoints) {
            if (world.isSolid(Math.floor(point.x / TILE_SIZE), Math.floor(point.y / TILE_SIZE))) return true;
        }
        return false;
    }

    draw(ctx: CanvasRenderingContext2D, camera: Camera) {
        let screenX = Math.floor(this.x - camera.x);
        let screenY = Math.floor(this.y - camera.y);
        
        ctx.save();
        ctx.translate(screenX + this.width / 2, screenY + this.height / 2);

        const angle = Math.atan2(this.lastDirection.y, this.lastDirection.x) + Math.PI / 2;
        ctx.rotate(angle);

        const isMoving = this.dx !== 0 || this.dy !== 0;
        const animFrame = Math.floor(frameCount / 8) % 2;
        const bob = isMoving ? 0 : Math.sin(frameCount * 0.1) * 2;
        
        const halfWidth = this.width / 2;
        const halfHeight = this.height / 2;
        
        // Legs
        const legWidth = 8;
        const legHeight = 20;
        const legY = halfHeight - legHeight;
        ctx.fillStyle = '#333';
        if (isMoving && animFrame === 0) {
            ctx.fillRect(-halfWidth + 4, legY, legWidth, legHeight);
            ctx.fillRect(halfWidth - 12, legY, legWidth, legHeight - 5);
        } else if (isMoving && animFrame === 1) {
            ctx.fillRect(-halfWidth + 4, legY, legWidth, legHeight - 5);
            ctx.fillRect(halfWidth - 12, legY, legWidth, legHeight);
        } else { // Idle
            ctx.fillRect(-halfWidth + 4, legY, legWidth, legHeight);
            ctx.fillRect(halfWidth - 12, legY, legWidth, legHeight);
        }

        // Body
        ctx.fillStyle = this.color; 
        ctx.fillRect(-halfWidth, -halfHeight + 10 + bob, this.width, this.height - 20);
        
        // Head
        ctx.fillStyle = '#c19a6b';
        const headWidth = 20;
        const headHeight = 20;
        ctx.fillRect(-headWidth / 2, -halfHeight + bob, headWidth, headHeight);

        // Eyes
        ctx.fillStyle = '#fff';
        const eyeY = -halfHeight + 8 + bob;
        ctx.fillRect(-6, eyeY, 4, 4);
        ctx.fillRect(2, eyeY, 4, 4);
        ctx.fillStyle = '#000';
        ctx.fillRect(-5, eyeY + 1, 2, 2);
        ctx.fillRect(3, eyeY + 1, 2, 2);

        ctx.restore();
        
        // Health bar
        const healthBarWidth = 40;
        const healthBarHeight = 6;
        const healthBarX = screenX + this.width / 2 - healthBarWidth / 2;
        const healthBarY = screenY - 15;
        ctx.fillStyle = '#333';
        ctx.fillRect(healthBarX, healthBarY, healthBarWidth, healthBarHeight);
        const currentHealthWidth = Math.max(0, (this.health / this.maxHealth) * healthBarWidth);
        ctx.fillStyle = this.health / this.maxHealth > 0.5 ? '#00ff00' : (this.health / this.maxHealth > 0.25 ? '#ffff00' : '#ff0000');
        ctx.fillRect(healthBarX, healthBarY, currentHealthWidth, healthBarHeight);
    }
    
    shoot() {
        const now = Date.now();
        if (now - this.lastShotTime < this.shootCooldown) return;
        this.lastShotTime = now;
        soundManager.play('shoot');
        const projectileX = this.x + this.width / 2;
        const projectileY = this.y + this.height / 2;
        const dir = this.lastDirection;
        const p = new Projectile(projectileX, projectileY, dir.x * 12, dir.y * 12);
        p.colors = ['#48cae4', '#ade8f4', '#90e0ef']; // Blueish projectiles
        projectiles.push(p);
    }
}

// --- PROJECTILES ---
class Projectile {
    x: number; y: number; width: number; height: number;
    velocityX: number; velocityY: number; colors: string[];
    constructor(x: number, y: number, velocityX: number, velocityY: number) {
        this.x = x; this.y = y; this.width = 12; this.height = 12;
        this.velocityX = velocityX; this.velocityY = velocityY;
        this.colors = ['#ffbe0b', '#fb5607', '#ff006e'];
    }
    update() { this.x += this.velocityX; this.y += this.velocityY; }
    draw(ctx: CanvasRenderingContext2D, camera: Camera) {
        const screenX = Math.floor(this.x - camera.x); const screenY = Math.floor(this.y - camera.y);
        const color = this.colors[Math.floor(frameCount / 3) % this.colors.length];
        
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(screenX, screenY, this.width, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;

        ctx.fillStyle = 'white';
        ctx.beginPath();
        ctx.arc(screenX, screenY, this.width * 0.5, 0, Math.PI * 2);
        ctx.fill();
    }
}
class EnemyProjectile extends Projectile {
    constructor(x: number, y: number, velocityX: number, velocityY: number) {
        super(x, y, velocityX, velocityY); this.colors = ['#00b4d8', '#ade8f4'];
        this.width = 14; this.height = 14;
    }
}

// --- ENEMIES ---
abstract class Enemy {
    x: number; y: number; width: number; height: number; color: string; speed: number;
    constructor(x: number, y: number) { this.x = x; this.y = y; this.width = 0; this.height = 0; this.color = 'grey'; this.speed = 0; }
    abstract update(): void; abstract draw(ctx: CanvasRenderingContext2D, camera: Camera): void;

    checkCollision(nextX: number, nextY: number): boolean {
        // Enemies' x/y is their center. Width/height is their diameter.
        const radius = this.width / 2;
        const checkPoints = [
            { x: nextX - radius, y: nextY - radius }, // Top-left
            { x: nextX + radius, y: nextY - radius }, // Top-right
            { x: nextX - radius, y: nextY + radius }, // Bottom-left
            { x: nextX + radius, y: nextY + radius }, // Bottom-right
        ];
        for (const point of checkPoints) {
            const tileX = Math.floor(point.x / TILE_SIZE);
            const tileY = Math.floor(point.y / TILE_SIZE);
            if (world.isSolid(tileX, tileY)) {
                return true;
            }
        }
        return false;
    }
}
class SlimeFollower extends Enemy {
    radius: number; detectionRadius: number;
    constructor(x: number, y: number) { 
        super(x, y); 
        this.radius = 15; 
        this.color = '#9ef01a'; 
        this.width = this.radius * 2; 
        this.height = this.radius * 2; 
        this.speed = 1.5; 
        this.detectionRadius = 400; 
    }
    update() {
        if (!player) return;
        const dx = player.x + player.width / 2 - this.x;
        const dy = player.y + player.height / 2 - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < this.detectionRadius && dist > 1) {
            const moveX = (dx / dist) * this.speed;
            const moveY = (dy / dist) * this.speed;

            if (!this.checkCollision(this.x + moveX, this.y)) {
                this.x += moveX;
            }
            if (!this.checkCollision(this.x, this.y + moveY)) {
                this.y += moveY;
            }
        }
    }
    draw(ctx: CanvasRenderingContext2D, camera: Camera) {
        const screenX = Math.floor(this.x - camera.x);
        const screenY = Math.floor(this.y - camera.y);

        const bob = Math.sin(frameCount * 0.2 + this.x) * 4;
        
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.ellipse(screenX, screenY, this.radius, this.radius - bob / 2, 0, 0, Math.PI * 2);
        ctx.fill();

        // Eyes
        const angle = Math.atan2(player.y - this.y, player.x - this.x);
        const eyeOffsetX = Math.cos(angle) * 5;
        const eyeOffsetY = Math.sin(angle) * 2;

        ctx.fillStyle = 'white';
        ctx.beginPath();
        ctx.arc(screenX - 5 + eyeOffsetX, screenY - 5 + eyeOffsetY, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(screenX + 5 + eyeOffsetX, screenY - 5 + eyeOffsetY, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'black';
        ctx.beginPath();
        ctx.arc(screenX - 5 + eyeOffsetX + Math.cos(angle), screenY - 5 + eyeOffsetY + Math.sin(angle), 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(screenX + 5 + eyeOffsetX + Math.cos(angle), screenY - 5 + eyeOffsetY + Math.sin(angle), 2, 0, Math.PI * 2);
        ctx.fill();
    }
}

class SlimeShooter extends Enemy {
    radius: number; detectionRadius: number; shootCooldown: number; lastShotTime: number;
    constructor(x: number, y: number) {
        super(x, y);
        this.radius = 20;
        this.color = '#00b4d8';
        this.width = this.radius * 2;
        this.height = this.radius * 2;
        this.speed = 0.5;
        this.detectionRadius = 500;
        this.shootCooldown = 2000;
        this.lastShotTime = 0;
    }
    update() {
        if (!player) return;
        const dx = player.x + player.width / 2 - this.x;
        const dy = player.y + player.height / 2 - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < this.detectionRadius) {
            // Try to maintain some distance
            if (dist < 200) {
                const moveX = -(dx / dist) * this.speed;
                const moveY = -(dy / dist) * this.speed;
                 if (!this.checkCollision(this.x + moveX, this.y)) this.x += moveX;
                 if (!this.checkCollision(this.x, this.y + moveY)) this.y += moveY;
            }

            const now = Date.now();
            if (now - this.lastShotTime > this.shootCooldown) {
                this.lastShotTime = now;
                const speed = 5;
                const projectileVelX = (dx / dist) * speed;
                const projectileVelY = (dy / dist) * speed;
                enemyProjectiles.push(new EnemyProjectile(this.x, this.y, projectileVelX, projectileVelY));
            }
        }
    }
    draw(ctx: CanvasRenderingContext2D, camera: Camera) {
        const screenX = Math.floor(this.x - camera.x);
        const screenY = Math.floor(this.y - camera.y);
        
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(screenX, screenY, this.radius, 0, Math.PI * 2);
        ctx.fill();

        const timeSinceShot = Date.now() - this.lastShotTime;
        const chargeRatio = Math.min(timeSinceShot / this.shootCooldown, 1);
        
        ctx.fillStyle = '#ade8f4';
        ctx.beginPath();
        ctx.arc(screenX, screenY, this.radius * chargeRatio * 0.8, 0, Math.PI * 2);
        ctx.fill();
        
        // Eye
        const angle = Math.atan2(player.y - this.y, player.x - this.x);
        const eyeOffsetX = Math.cos(angle) * 8;
        const eyeOffsetY = Math.sin(angle) * 4;
        ctx.fillStyle = 'white';
        ctx.beginPath();
        ctx.arc(screenX + eyeOffsetX, screenY + eyeOffsetY, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'black';
        ctx.beginPath();
        ctx.arc(screenX + eyeOffsetX, screenY + eyeOffsetY, 3, 0, Math.PI * 2);
        ctx.fill();
    }
}

class Particle {
    x: number; y: number; size: number;
    velocityX: number; velocityY: number;
    color: string; life: number; maxLife: number;
    constructor(x: number, y: number, color: string) {
        this.x = x; this.y = y;
        this.size = Math.random() * 10 + 5;
        this.velocityX = (Math.random() - 0.5) * 4;
        this.velocityY = (Math.random() - 0.5) * 4;
        this.color = color;
        this.maxLife = Math.random() * 30 + 20;
        this.life = this.maxLife;
    }
    update() {
        this.x += this.velocityX;
        this.y += this.velocityY;
        this.life--;
    }
    draw(ctx: CanvasRenderingContext2D, camera: Camera) {
        const screenX = Math.floor(this.x - camera.x);
        const screenY = Math.floor(this.y - camera.y);
        ctx.globalAlpha = this.life / this.maxLife;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(screenX, screenY, this.size * (this.life / this.maxLife), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
    }
}

enum CollectibleType { COIN, HEART }
class Collectible {
    x: number; y: number; type: CollectibleType;
    width: number; height: number;
    life: number; bob: number;
    constructor(x: number, y: number, type: CollectibleType) {
        this.x = x; this.y = y; this.type = type;
        this.width = 20; this.height = 20;
        this.life = 600; // Despawns after 10 seconds
        this.bob = Math.random() * Math.PI * 2;
    }

    update() {
        this.life--;
    }

    draw(ctx: CanvasRenderingContext2D, camera: Camera) {
        const screenX = this.x - camera.x;
        const screenY = this.y - camera.y + Math.sin(this.bob + frameCount * 0.1) * 5;
        
        if (this.type === CollectibleType.COIN) {
            ctx.fillStyle = '#ffd700';
            ctx.beginPath();
            ctx.arc(screenX, screenY, this.width / 2, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fca311';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = 'bold 14px sans-serif';
            ctx.fillText('$', screenX, screenY);
        } else if (this.type === CollectibleType.HEART) {
            drawHeart(ctx, screenX - this.width/2, screenY - this.height/2, this.width, this.height, '#e63946');
        }
    }
}

// --- HELPER FUNCTIONS ---
function isColliding(rect1: {x:number, y:number, width:number, height:number}, rect2: {x:number, y:number, width:number, height:number}): boolean {
    return rect1.x < rect2.x + rect2.width &&
           rect1.x + rect1.width > rect2.x &&
           rect1.y < rect2.y + rect2.height &&
           rect1.y + rect1.height > rect2.y;
}

// --- GAME LOGIC ---

function spawnCharutoPerdido() {
    const spawnX = player.x;
    const spawnY = player.y;
    const safeRadiusSq = 500 * 500;
    
    let charutoPlaced = false;
    while (!charutoPlaced) {
        const x = Math.random() * WORLD_WIDTH;
        const y = Math.random() * WORLD_HEIGHT;
        const distSq = Math.pow(x - spawnX, 2) + Math.pow(y - spawnY, 2);
        // Place it far from the player's current position
        if (distSq > safeRadiusSq * 4) { 
            const tileX = Math.floor(x / TILE_SIZE);
            const tileY = Math.floor(y / TILE_SIZE);
            if (!world.isSolid(tileX, tileY)) {
                charutoPerdido = { x, y, width: 40, height: 15 };
                charutoPlaced = true;
            }
        }
    }
}

function setupLevel(newLevel: number, playerData: SavedPlayerData | null = null) {
    level = newLevel;
    transitionDirection = 'in';
    transitionAlpha = 1;
    
    setTimeout(() => {
        enemies = [];
        projectiles = [];
        enemyProjectiles = [];
        particles = [];
        collectibles = [];
        tioSornas = null;
        isPaused = false;
        pauseMenuState = 'none';
        charutoPerdido = null; // Charuto does not spawn at the beginning

        const spawnX = WORLD_WIDTH / 2;
        const spawnY = WORLD_HEIGHT - 200;

        player = new Player(spawnX, spawnY);
        
        if (playerData) {
            player.maxHealth = playerData.maxHealth;
            player.health = playerData.health;
            player.lives = playerData.lives;
            player.coins = playerData.coins;
            player.hasGanjaCompass = playerData.hasGanjaCompass;
            player.hasCoinDoubler = playerData.hasCoinDoubler;
        }
        
        world = new World();
        camera = new Camera();

        const enemyCount = 30 + level * 6; // Balanced enemy count
        const safeRadiusSq = 500 * 500; // Use squared distance for performance

        for (let i = 0; i < enemyCount; i++) {
            let placed = false;
            while (!placed) {
                const x = Math.random() * WORLD_WIDTH;
                const y = Math.random() * WORLD_HEIGHT;

                const distSq = Math.pow(x - spawnX, 2) + Math.pow(y - spawnY, 2);

                if (distSq > safeRadiusSq) {
                    const tileX = Math.floor(x / TILE_SIZE);
                    const tileY = Math.floor(y / TILE_SIZE);
                    if (!world.isSolid(tileX, tileY)) {
                         if (Math.random() > 0.3) { // 70% chance of follower
                            enemies.push(new SlimeFollower(x, y));
                        } else {
                            enemies.push(new SlimeShooter(x, y));
                        }
                        placed = true;
                    }
                }
            }
        }
        
        transitionDirection = 'out';
        gameState = 'playing';
    }, 500); // Wait for fade-in to complete
}


function update() {
    frameCount++;
    
    // Update UI transitions
    const transitionSpeed = 0.07;
    if (isMapView) {
        mapOpenProgress = Math.min(1, mapOpenProgress + transitionSpeed);
    } else {
        mapOpenProgress = Math.max(0, mapOpenProgress - transitionSpeed);
    }
    if (isShopOpen) {
        shopOpenProgress = Math.min(1, shopOpenProgress + transitionSpeed);
    } else {
        shopOpenProgress = Math.max(0, shopOpenProgress - transitionSpeed);
    }
    
    // Update UI animations
    uiAnimations.forEach((anim, i) => {
        anim.y -= 1;
        anim.life--;
        if (anim.life <= 0) {
            uiAnimations.splice(i, 1);
        }
    });

    if (gameState === 'playing') {
        if (mapOpenProgress > 0 || shopOpenProgress > 0 || isPaused) return;

        player.update();
        tioSornas?.update();
        camera.update(player);

        // Shooting logic
        if (isMobile) {
            if (aimStick.active) {
                player.shoot();
            }
        } else {
            if (keys['2']) {
                player.shoot();
            }
        }

        projectiles.forEach((p, i) => {
            p.update();
            if (p.x < 0 || p.x > WORLD_WIDTH || p.y < 0 || p.y > WORLD_HEIGHT) {
                projectiles.splice(i, 1);
            }
        });
        
        enemyProjectiles.forEach((p, i) => {
            p.update();
            if (p.x < 0 || p.x > WORLD_WIDTH || p.y < 0 || p.y > WORLD_HEIGHT) {
                enemyProjectiles.splice(i, 1);
            }
        });

        enemies.forEach(e => e.update());

        particles.forEach((p, i) => {
            p.update();
            if (p.life <= 0) particles.splice(i, 1);
        });
        
        collectibles.forEach((c, i) => {
            c.update();
            if (c.life <= 0) collectibles.splice(i, 1);
        });

        // --- COLLISION DETECTION ---

        for (let i = projectiles.length - 1; i >= 0; i--) {
            const p = projectiles[i];
            for (let j = enemies.length - 1; j >= 0; j--) {
                const e = enemies[j];
                const dist = Math.sqrt(Math.pow(p.x - e.x, 2) + Math.pow(p.y - e.y, 2));
                if (dist < e.width / 2) {
                    projectiles.splice(i, 1);
                    enemies.splice(j, 1);
                    soundManager.play('enemyHit');
                    player.coins += player.hasCoinDoubler ? 10 : 5;

                    for (let k = 0; k < 15; k++) {
                        particles.push(new Particle(e.x, e.y, e.color));
                    }
                    
                    if(Math.random() < 0.2) {
                        collectibles.push(new Collectible(e.x, e.y, CollectibleType.COIN));
                    } else if (Math.random() < 0.05) {
                         collectibles.push(new Collectible(e.x, e.y, CollectibleType.HEART));
                    }

                    break;
                }
            }
        }
        
        for (let i = enemyProjectiles.length - 1; i >= 0; i--) {
            const p = enemyProjectiles[i];
            let projectileHitSomething = false;

            if (isColliding({x: p.x - p.width/2, y: p.y - p.width/2, width: p.width, height: p.height}, player)) {
                player.takeDamage(1);
                projectileHitSomething = true;
            } 
            
            if (!projectileHitSomething && tioSornas && isColliding({x: p.x - p.width/2, y: p.y - p.width/2, width: p.width, height: p.height}, tioSornas)) {
                tioSornas.takeDamage(1);
                projectileHitSomething = true;
            }

            if (projectileHitSomething) {
                enemyProjectiles.splice(i, 1);
                for (let k = 0; k < 10; k++) {
                    particles.push(new Particle(p.x, p.y, p.colors[0]));
                }
            }
        }

        enemies.forEach(e => {
            if (isColliding({x: e.x - e.width/2, y: e.y - e.width/2, width: e.width, height: e.height}, player)) {
                player.takeDamage(1);
            }
            if (tioSornas && isColliding({x: e.x - e.width/2, y: e.y - e.width/2, width: e.width, height: e.height}, tioSornas)) {
                tioSornas.takeDamage(1);
            }
        });

        for(let i = collectibles.length - 1; i >= 0; i--) {
            const c = collectibles[i];
            if (isColliding(player, {x: c.x - c.width/2, y: c.y - c.height/2, width: c.width, height: c.height})) {
                soundManager.play('pickup');
                if (c.type === CollectibleType.COIN) {
                    player.coins += player.hasCoinDoubler ? 20 : 10;
                } else if (c.type === CollectibleType.HEART) {
                    if (player.health < player.maxHealth) player.health++;
                }
                collectibles.splice(i, 1);
            }
        }

        // --- WIN CONDITION ---
        if (charutoPerdido && isColliding(player, charutoPerdido)) {
            gameState = 'levelTransition';
            soundManager.play('levelComplete');
            player.coins += 200;
            uiAnimations.push({
                text: "+200 moedas!",
                x: SCREEN_WIDTH / 2,
                y: SCREEN_HEIGHT / 2 + 100,
                life: 120, // 2 seconds
                maxLife: 120
            });
            for (let i = 0; i < 50; i++) {
                particles.push(new Particle(charutoPerdido.x + charutoPerdido.width / 2, charutoPerdido.y + charutoPerdido.height / 2, '#FFD700'));
            }
            charutoPerdido = null; // Remove it so it's not checked/drawn again
            setTimeout(() => setupLevel(level + 1, player), 2000);
        }


    } else if (gameState === 'menu') {
        menuCamera.pan(0.5, 0);
        menuParticles.forEach(p => {
             p.x += p.velocityX;
             p.y += p.velocityY;
             if (p.x > SCREEN_WIDTH || p.x < 0) p.velocityX *= -1;
             if (p.y > SCREEN_HEIGHT || p.y < 0) p.velocityY *= -1;
        });
    }
}

// --- DRAWING FUNCTIONS ---

function drawHUD() {
    // Health
    for (let i = 0; i < player.maxHealth; i++) {
        const color = i < player.health ? '#e63946' : '#555';
        drawHeart(ctx, 20 + i * 40, 20, 30, 30, color);
    }
    // Lives
    ctx.fillStyle = '#fff';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`x ${player.lives}`, 20 + player.maxHealth * 40, 35);

    // Coins
    ctx.fillStyle = '#ffd700';
    ctx.beginPath();
    ctx.arc(30, 80, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fca311';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('$', 30, 80);
    ctx.fillStyle = '#fff';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${player.coins}`, 55, 80);
    
    // Exit Button (only on non-mobile)
    if (!isMobile) {
        ctx.fillStyle = exitButton.isHovered ? '#c9ada7' : '#9a8c98';
        ctx.fillRect(exitButton.x, exitButton.y, exitButton.width, exitButton.height);
        ctx.strokeStyle = '#f1faee';
        ctx.lineWidth = 2;
        ctx.strokeRect(exitButton.x, exitButton.y, exitButton.width, exitButton.height);
        ctx.fillStyle = '#1d3557';
        ctx.font = '20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Sair', exitButton.x + exitButton.width / 2, exitButton.y + exitButton.height / 2);
    }


    // Level
    ctx.font = '24px sans-serif';
    ctx.textBaseline = 'middle';
    if (isMobile) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.textAlign = 'center';
        ctx.fillRect(SCREEN_WIDTH / 2 - 60, 10, 120, 40);
        ctx.fillStyle = '#fff';
        ctx.fillText(`Nível ${level}`, SCREEN_WIDTH / 2, 35);
    } else {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(SCREEN_WIDTH - 120, 10, 110, 40);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'right';
        ctx.fillText(`Nível ${level}`, SCREEN_WIDTH - 20, 35);
    }
}

function drawMinimap() {
    const minimapSize = 200;
    const minimapMargin = 20;
    const minimapX = SCREEN_WIDTH - minimapSize - minimapMargin;
    const minimapY = minimapMargin;
    const minimapCenterX = minimapX + minimapSize / 2;
    const minimapCenterY = minimapY + minimapSize / 2;
    const radius = minimapSize / 2;

    ctx.save();
    ctx.globalAlpha = 0.85;

    // Outer border
    ctx.beginPath();
    ctx.arc(minimapCenterX, minimapCenterY, radius + 5, 0, Math.PI * 2);
    ctx.fillStyle = '#4a2c2a'; // Dark wood color
    ctx.fill();
    
    // Inner border
    ctx.beginPath();
    ctx.arc(minimapCenterX, minimapCenterY, radius + 2, 0, Math.PI * 2);
    ctx.strokeStyle = '#b48a6a'; // Lighter wood
    ctx.lineWidth = 4;
    ctx.stroke();

    // Clip to circle
    ctx.beginPath();
    ctx.arc(minimapCenterX, minimapCenterY, radius, 0, Math.PI * 2);
    ctx.clip();
    
    // Parchment background
    ctx.fillStyle = '#e8dcb5';
    ctx.fillRect(minimapX, minimapY, minimapSize, minimapSize);

    // Draw map tiles
    const mapScale = minimapSize / WORLD_WIDTH;
    for(let y = 0; y < WORLD_HEIGHT_TILES; y++) {
        for(let x = 0; x < WORLD_WIDTH_TILES; x++) {
            if(!world.fog[y][x]) {
                const tileType = world.grid[y][x];
                ctx.fillStyle = TILE_COLORS[tileType].base;
                ctx.fillRect(minimapX + x * TILE_SIZE * mapScale, minimapY + y * TILE_SIZE * mapScale, TILE_SIZE * mapScale + 1, TILE_SIZE * mapScale + 1);
            }
        }
    }
    
    // Draw enemies
    ctx.fillStyle = '#e63946'; // red
    enemies.forEach(e => {
        const tileX = Math.floor(e.x / TILE_SIZE);
        const tileY = Math.floor(e.y / TILE_SIZE);
        if (!world.fog[tileY]?.[tileX]) {
             const x = minimapX + (e.x / WORLD_WIDTH) * minimapSize;
             const y = minimapY + (e.y / WORLD_HEIGHT) * minimapSize;
             ctx.beginPath();
             ctx.arc(x, y, 2, 0, Math.PI * 2);
             ctx.fill();
        }
    });

    // Draw Charuto Perdido if compass is owned
    if (player.hasGanjaCompass && charutoPerdido) {
        const charutoMapX = minimapX + (charutoPerdido.x / WORLD_WIDTH) * minimapSize;
        const charutoMapY = minimapY + (charutoPerdido.y / WORLD_HEIGHT) * minimapSize;
        
        ctx.save();
        ctx.translate(charutoMapX, charutoMapY);
        ctx.rotate(frameCount * 0.05); // Gentle rotation
        const scale = 1 + Math.sin(frameCount * 0.1) * 0.1;
        ctx.scale(scale, scale);
        drawGanjaLeaf(ctx, 0, 0, 10);
        ctx.restore();
    }
    
    // Draw player
    const playerMapX = minimapX + (player.x / WORLD_WIDTH) * minimapSize;
    const playerMapY = minimapY + (player.y / WORLD_HEIGHT) * minimapSize;
    const playerDotSize = 4 + Math.sin(frameCount * 0.2) * 1.5;
    ctx.beginPath();
    ctx.arc(playerMapX, playerMapY, playerDotSize, 0, Math.PI*2);
    ctx.fillStyle = player.color;
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore(); // Restore from clipping

    // Add compass markings after restoring from clip
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#f1faee';
    ctx.font = 'bold 16px "Segoe UI", fantasy';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', minimapCenterX, minimapY - 8);
    ctx.fillText('S', minimapCenterX, minimapY + minimapSize + 8);
    ctx.fillText('W', minimapX - 8, minimapCenterY);
    ctx.fillText('E', minimapX + minimapSize + 8, minimapCenterY);
    ctx.restore();
}

function drawMap() {
    if (mapOpenProgress === 0) return;
    const ease = (t: number) => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    const easedProgress = ease(mapOpenProgress);

    ctx.save();
    ctx.globalAlpha = easedProgress;

    ctx.fillStyle = 'rgba(20, 15, 10, 0.85)';
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);

    const mapScale = isMobile ? 0.08 : 0.1;
    const mapWidth = WORLD_WIDTH * mapScale;
    const mapHeight = WORLD_HEIGHT * mapScale;
    const targetX = (SCREEN_WIDTH - mapWidth) / 2;
    const targetY = (SCREEN_HEIGHT - mapHeight) / 2;

    const currentScale = easedProgress;
    ctx.translate(SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2);
    ctx.scale(currentScale, currentScale);
    ctx.translate(-SCREEN_WIDTH / 2, -SCREEN_HEIGHT / 2);

    ctx.fillStyle = '#e8dcb5';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 20;
    ctx.fillRect(targetX, targetY, mapWidth, mapHeight);
    ctx.shadowBlur = 0;

    ctx.strokeStyle = '#855a3e';
    ctx.lineWidth = 10;
    ctx.strokeRect(targetX - 5, targetY - 5, mapWidth + 10, mapHeight + 10);
    ctx.strokeStyle = '#b48a6a';
    ctx.lineWidth = 4;
    ctx.strokeRect(targetX - 5, targetY - 5, mapWidth + 10, mapHeight + 10);
    
    for(let y = 0; y < WORLD_HEIGHT_TILES; y++) {
        for(let x = 0; x < WORLD_WIDTH_TILES; x++) {
            if(!world.fog[y][x]) {
                const tileType = world.grid[y][x];
                ctx.fillStyle = TILE_COLORS[tileType].base;
                ctx.fillRect(targetX + x * TILE_SIZE * mapScale, targetY + y * TILE_SIZE * mapScale, TILE_SIZE * mapScale + 1, TILE_SIZE * mapScale + 1);
            }
        }
    }

    const playerMapX = targetX + (player.x / WORLD_WIDTH) * mapWidth;
    const playerMapY = targetY + (player.y / WORLD_HEIGHT) * mapHeight;
    const playerDotSize = 4 + Math.sin(frameCount * 0.2) * 1.5;
    ctx.beginPath();
    ctx.arc(playerMapX, playerMapY, playerDotSize, 0, Math.PI*2);
    ctx.fillStyle = player.color;
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Draw Charuto Perdido if compass is owned
    if (player.hasGanjaCompass && charutoPerdido) {
        const charutoMapX = targetX + (charutoPerdido.x / WORLD_WIDTH) * mapWidth;
        const charutoMapY = targetY + (charutoPerdido.y / WORLD_HEIGHT) * mapHeight;
        
        ctx.save();
        ctx.translate(charutoMapX, charutoMapY);
        ctx.rotate(frameCount * 0.05); // Gentle rotation
        const scale = 1 + Math.sin(frameCount * 0.1) * 0.1; // Pulsing
        ctx.scale(scale, scale);
        drawGanjaLeaf(ctx, 0, 0, 20); // Make it a bit bigger than on minimap
        ctx.restore();
    }

    ctx.restore();

    ctx.save();
    ctx.globalAlpha = easedProgress;
    ctx.fillStyle = 'white';
    ctx.font = '30px "Segoe UI", fantasy';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'black';
    ctx.shadowBlur = 10;
    ctx.fillText('Mapa do Mundo', SCREEN_WIDTH / 2, (isMobile ? 150 : 80) * easedProgress);
    ctx.font = '20px sans-serif';
    ctx.fillText(`Pressione "M" ou toque para fechar`, SCREEN_WIDTH / 2, SCREEN_HEIGHT - 60 + 80 * (1 - easedProgress));
    ctx.restore();
}

function drawShop() {
    if (shopOpenProgress === 0) return;
    const ease = (t: number) => 1-(--t)*t*t*t; // Ease out quart
    const easedProgress = ease(shopOpenProgress);

    ctx.save();
    ctx.globalAlpha = easedProgress;

    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
    
    const panelWidth = isMobile ? SCREEN_WIDTH * 0.9 : 500;
    const panelHeight = isMobile ? 700 : 650;
    const panelX = SCREEN_WIDTH/2 - panelWidth/2;
    const panelY = -panelHeight + (SCREEN_HEIGHT/2 - panelHeight/2 + panelHeight) * easedProgress;
    
    const heartBtnX = SCREEN_WIDTH/2 - 125;
    const compassBtnX = SCREEN_WIDTH/2 - 125;
    const sornasBtnX = SCREEN_WIDTH/2 - 125;
    const doublerBtnX = SCREEN_WIDTH/2 - 125;
    const backBtnX = SCREEN_WIDTH/2 - 75;

    // Wood Panel
    ctx.fillStyle = '#6f4e37';
    ctx.fillRect(panelX, panelY, panelWidth, panelHeight);
    ctx.strokeStyle = '#4a2c2a';
    ctx.lineWidth = 1;
    ctx.globalAlpha = easedProgress * 0.2;
    for(let i = 0; i < panelWidth; i += 20) {
        ctx.beginPath();
        ctx.moveTo(panelX + i + Math.random() * 10 - 5, panelY);
        ctx.lineTo(panelX + i + Math.random() * 10 - 5, panelY + panelHeight);
        ctx.stroke();
    }
    ctx.globalAlpha = easedProgress;

    // Border
    ctx.strokeStyle = '#4a2c2a';
    ctx.lineWidth = 15;
    ctx.strokeRect(panelX, panelY, panelWidth, panelHeight);
    
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = 'white';
    ctx.font = '40px "Segoe UI", fantasy';
    ctx.shadowColor = 'black';
    ctx.shadowBlur = 10;
    ctx.fillText('A Loja', panelX + panelWidth/2, panelY + 60);
    ctx.shadowBlur = 0;
    
    ctx.fillStyle = '#ffd700';
    ctx.font = '30px sans-serif';
    ctx.fillText(`Suas Moedas: ${player.coins}`, panelX + panelWidth/2, panelY + 110);

    // Update button positions for drawing and interaction
    const heartBtn = buyHeartButton;
    heartBtn.x = heartBtnX;
    heartBtn.y = panelY + 170;
    const compassBtn = buyCompassButton;
    compassBtn.x = compassBtnX;
    compassBtn.y = panelY + 260;
    const sornasBtn = buySornasButton;
    sornasBtn.x = sornasBtnX;
    sornasBtn.y = panelY + 350;
    const doublerBtn = buyDoublerButton;
    doublerBtn.x = doublerBtnX;
    doublerBtn.y = panelY + 440;
    const backBtn = backButton;
    backBtn.x = backBtnX;
    backBtn.y = panelY + 540;
    
    // Buy Heart Button
    ctx.fillStyle = heartBtn.isHovered ? '#6c757d' : '#adb5bd';
    ctx.fillRect(heartBtn.x, heartBtn.y, heartBtn.width, heartBtn.height);
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.strokeRect(heartBtn.x, heartBtn.y, heartBtn.width, heartBtn.height);
    
    drawHeart(ctx, heartBtn.x + 20, heartBtn.y + 20, 30, 30, '#e63946');
    ctx.fillStyle = 'black';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Comprar', heartBtn.x + 100, heartBtn.y + heartBtn.height / 2);
    ctx.fillStyle = '#ffd700';
    ctx.beginPath();
    ctx.arc(heartBtn.x + 175, heartBtn.y + heartBtn.height / 2, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fca311';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('$', heartBtn.x + 175, heartBtn.y + heartBtn.height / 2);
    ctx.fillStyle = 'black';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('100', heartBtn.x + 195, heartBtn.y + heartBtn.height / 2);

    // Buy Compass Button
    ctx.textAlign = 'center';
    if (player.hasGanjaCompass) {
        ctx.fillStyle = '#555'; // Greyed out
        ctx.fillRect(compassBtn.x, compassBtn.y, compassBtn.width, compassBtn.height);
        ctx.strokeStyle = '#888';
        ctx.strokeRect(compassBtn.x, compassBtn.y, compassBtn.width, compassBtn.height);
        
        drawGanjaLeaf(ctx, compassBtn.x + 35, compassBtn.y + 35, 30);
        ctx.fillStyle = '#ccc';
        ctx.font = '24px sans-serif';
        ctx.fillText('Comprado', compassBtn.x + 155, compassBtn.y + compassBtn.height / 2);

    } else {
        ctx.fillStyle = compassBtn.isHovered ? '#6c757d' : '#adb5bd';
        ctx.fillRect(compassBtn.x, compassBtn.y, compassBtn.width, compassBtn.height);
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.strokeRect(compassBtn.x, compassBtn.y, compassBtn.width, compassBtn.height);
        
        drawGanjaLeaf(ctx, compassBtn.x + 35, compassBtn.y + 35, 30);
        ctx.fillStyle = 'black';
        ctx.font = '20px sans-serif';
        ctx.fillText('Bússola Ganja', compassBtn.x + 155, compassBtn.y + compassBtn.height / 2 - 10);
        
        ctx.fillStyle = '#ffd700';
        ctx.beginPath();
        ctx.arc(compassBtn.x + 130, compassBtn.y + compassBtn.height / 2 + 15, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fca311';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('$', compassBtn.x + 130, compassBtn.y + compassBtn.height / 2 + 15);
        
        ctx.fillStyle = 'black';
        ctx.font = '24px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('200', compassBtn.x + 150, compassBtn.y + compassBtn.height / 2 + 15);
    }
    
    // Buy Tio Sornas Button
    ctx.textAlign = 'center';
    if (player.hasTioSornasForLevel) {
        ctx.fillStyle = '#555'; // Greyed out
        ctx.fillRect(sornasBtn.x, sornasBtn.y, sornasBtn.width, sornasBtn.height);
        ctx.strokeStyle = '#888';
        ctx.strokeRect(sornasBtn.x, sornasBtn.y, sornasBtn.width, sornasBtn.height);
        drawSornasIcon(ctx, sornasBtn.x + 35, sornasBtn.y + 35, 30);
        ctx.fillStyle = '#ccc';
        ctx.font = '24px sans-serif';
        ctx.fillText('Comprado', sornasBtn.x + 155, sornasBtn.y + sornasBtn.height / 2);
    } else {
        ctx.fillStyle = sornasBtn.isHovered ? '#6c757d' : '#adb5bd';
        ctx.fillRect(sornasBtn.x, sornasBtn.y, sornasBtn.width, sornasBtn.height);
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.strokeRect(sornasBtn.x, sornasBtn.y, sornasBtn.width, sornasBtn.height);
        drawSornasIcon(ctx, sornasBtn.x + 35, sornasBtn.y + 35, 30);
        ctx.fillStyle = 'black';
        ctx.font = '20px sans-serif';
        ctx.fillText('Tio Sornas', sornasBtn.x + 155, sornasBtn.y + sornasBtn.height / 2 - 10);
        ctx.fillStyle = '#ffd700';
        ctx.beginPath();
        ctx.arc(sornasBtn.x + 130, sornasBtn.y + sornasBtn.height / 2 + 15, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fca311';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('$', sornasBtn.x + 130, sornasBtn.y + sornasBtn.height / 2 + 15);
        ctx.fillStyle = 'black';
        ctx.font = '24px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('300', sornasBtn.x + 150, sornasBtn.y + sornasBtn.height / 2 + 15);
    }
    
    // Buy Coin Doubler Button
    ctx.textAlign = 'center';
    if (player.hasCoinDoubler) {
        ctx.fillStyle = '#555'; // Greyed out
        ctx.fillRect(doublerBtn.x, doublerBtn.y, doublerBtn.width, doublerBtn.height);
        ctx.strokeStyle = '#888';
        ctx.strokeRect(doublerBtn.x, doublerBtn.y, doublerBtn.width, doublerBtn.height);
        drawCoinDoublerIcon(ctx, doublerBtn.x + 35, doublerBtn.y + 35, 30);
        ctx.fillStyle = '#ccc';
        ctx.font = '24px sans-serif';
        ctx.fillText('Comprado', doublerBtn.x + 155, doublerBtn.y + doublerBtn.height / 2);
    } else {
        ctx.fillStyle = doublerBtn.isHovered ? '#6c757d' : '#adb5bd';
        ctx.fillRect(doublerBtn.x, doublerBtn.y, doublerBtn.width, doublerBtn.height);
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.strokeRect(doublerBtn.x, doublerBtn.y, doublerBtn.width, doublerBtn.height);
        drawCoinDoublerIcon(ctx, doublerBtn.x + 35, doublerBtn.y + 35, 30);
        ctx.fillStyle = 'black';
        ctx.font = '20px sans-serif';
        ctx.fillText('Dobra a Puta', doublerBtn.x + 155, doublerBtn.y + doublerBtn.height / 2 - 10);
        ctx.fillStyle = '#ffd700';
        ctx.beginPath();
        ctx.arc(doublerBtn.x + 130, doublerBtn.y + doublerBtn.height / 2 + 15, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fca311';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('$', doublerBtn.x + 130, doublerBtn.y + doublerBtn.height / 2 + 15);
        ctx.fillStyle = 'black';
        ctx.font = '24px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('100', doublerBtn.x + 150, doublerBtn.y + doublerBtn.height / 2 + 15);
    }

    // Back Button
    ctx.textAlign = 'center';
    ctx.fillStyle = backBtn.isHovered ? '#c9ada7' : '#9a8c98';
    ctx.fillRect(backBtn.x, backBtn.y, backBtn.width, backBtn.height);
    ctx.strokeStyle = 'white';
    ctx.strokeRect(backBtn.x, backBtn.y, backBtn.width, backBtn.height);
    ctx.fillStyle = 'black';
    ctx.font = '20px sans-serif';
    ctx.fillText('Voltar', backBtn.x + backBtn.width/2, backBtn.y + backBtn.height/2);

    ctx.fillStyle = 'white';
    ctx.font = '18px sans-serif';
    ctx.fillText(`Pressione "B" ${isMobile ? 'ou o ícone' : ''} para fechar`, panelX + panelWidth/2, panelY + panelHeight - 20);
    ctx.restore();
}

function drawUiAnimations() {
    uiAnimations.forEach(anim => {
        ctx.save();
        const alpha = Math.sin((anim.life / anim.maxLife) * Math.PI); // Fade in and out
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'white';
        ctx.font = 'bold 24px sans-serif';
        ctx.textAlign = 'center';
        ctx.shadowColor = 'black';
        ctx.shadowBlur = 5;
        ctx.fillText(anim.text, anim.x, anim.y);
        ctx.restore();
    });
}

function drawTouchControls() {
    if (!isMobile || gameState !== 'playing' || isMapView || isShopOpen || isPaused) return;

    // Move Stick Base
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.beginPath();
    ctx.arc(moveStick.baseX, moveStick.baseY, moveStick.radius, 0, Math.PI * 2);
    ctx.fill();

    // Move Stick Knob
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.beginPath();
    ctx.arc(moveStick.knobX, moveStick.knobY, moveStick.knobRadius, 0, Math.PI * 2);
    ctx.fill();
    
    // Aim Stick Base
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.beginPath();
    ctx.arc(aimStick.baseX, aimStick.baseY, aimStick.radius, 0, Math.PI * 2);
    ctx.fill();

    // Aim Stick Knob
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.beginPath();
    ctx.arc(aimStick.knobX, aimStick.knobY, aimStick.knobRadius, 0, Math.PI * 2);
    ctx.fill();
    
    // Map and Shop buttons
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.fillRect(mobileMapButton.x, mobileMapButton.y, mobileMapButton.width, mobileMapButton.height);
    ctx.fillRect(mobileShopButton.x, mobileShopButton.y, mobileShopButton.width, mobileShopButton.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = 'white';
    ctx.fillText('Mapa', mobileMapButton.x + mobileMapButton.width/2, mobileMapButton.y + mobileMapButton.height/2);
    ctx.fillText('Loja', mobileShopButton.x + mobileShopButton.width/2, mobileShopButton.y + mobileShopButton.height/2);
}

function drawGame() {
    ctx.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
    world.draw(ctx, camera);
    if (charutoPerdido) drawCharutoPerdido(ctx, camera);
    collectibles.forEach(c => c.draw(ctx, camera));
    projectiles.forEach(p => p.draw(ctx, camera));
    enemyProjectiles.forEach(p => p.draw(ctx, camera));
    enemies.forEach(e => e.draw(ctx, camera));
    player.draw(ctx, camera);
    tioSornas?.draw(ctx, camera);
    particles.forEach(p => p.draw(ctx, camera));
    drawHUD();
    drawMinimap();
}

function drawPauseMenu() {
    if (!isPaused) return;

    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);

    ctx.fillStyle = '#333';
    ctx.fillRect(SCREEN_WIDTH / 2 - 250, SCREEN_HEIGHT / 2 - 100, 500, 200);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(SCREEN_WIDTH / 2 - 250, SCREEN_HEIGHT / 2 - 100, 500, 200);

    ctx.textAlign = 'center';
    ctx.fillStyle = 'white';
    ctx.font = '24px sans-serif';

    if (pauseMenuState === 'exit_confirm') {
        ctx.fillText('Tem certeza que deseja sair para o menu?', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 60);
        ctx.font = '18px sans-serif';
        ctx.fillText('Todo o progresso neste nível será perdido.', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 30);
        
        // Sim button
        ctx.fillStyle = confirmExitButton.isHovered ? '#e63946' : '#a8dadc';
        ctx.fillRect(confirmExitButton.x, confirmExitButton.y, confirmExitButton.width, confirmExitButton.height);
        ctx.fillStyle = '#1d3557';
        ctx.font = '20px sans-serif';
        ctx.fillText('Sim', confirmExitButton.x + confirmExitButton.width / 2, confirmExitButton.y + confirmExitButton.height / 2);

        // Não button
        ctx.fillStyle = cancelExitButton.isHovered ? '#e63946' : '#a8dadc';
        ctx.fillRect(cancelExitButton.x, cancelExitButton.y, cancelExitButton.width, cancelExitButton.height);
        ctx.fillStyle = '#1d3557';
        ctx.font = '20px sans-serif';
        ctx.fillText('Não', cancelExitButton.x + cancelExitButton.width / 2, cancelExitButton.y + cancelExitButton.height / 2);

    } else if (pauseMenuState === 'new_game_confirm') {
        ctx.fillText('Isso irá apagar seu jogo salvo.', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 50);
        ctx.fillText('Deseja continuar?', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 20);

        // Sim button
        ctx.fillStyle = confirmExitButton.isHovered ? '#e63946' : '#a8dadc';
        ctx.fillRect(confirmExitButton.x, confirmExitButton.y, confirmExitButton.width, confirmExitButton.height);
        ctx.fillStyle = '#1d3557';
        ctx.font = '20px sans-serif';
        ctx.fillText('Sim', confirmExitButton.x + confirmExitButton.width / 2, confirmExitButton.y + confirmExitButton.height / 2);

        // Não button
        ctx.fillStyle = cancelExitButton.isHovered ? '#e63946' : '#a8dadc';
        ctx.fillRect(cancelExitButton.x, cancelExitButton.y, cancelExitButton.width, cancelExitButton.height);
        ctx.fillStyle = '#1d3557';
        ctx.font = '20px sans-serif';
        ctx.fillText('Não', cancelExitButton.x + cancelExitButton.width / 2, cancelExitButton.y + cancelExitButton.height / 2);
    }
}

function drawMenu() {
    menuWorld.draw(ctx, menuCamera, false);
    
    menuParticles.forEach(p => {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.life / p.maxLife;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
    });

    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0,0, SCREEN_WIDTH, SCREEN_HEIGHT);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f2e9e4';

    if (isMobile) {
        ctx.font = '55px "Segoe UI", fantasy';
        ctx.fillText('MIKE EM BUSCA DO', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 200);
        ctx.font = '70px "Segoe UI", fantasy';
        ctx.fillStyle = '#ffc300';
        ctx.fillText('CHARUTO', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 120);
        ctx.fillText('PERDIDO', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 40);
    } else {
        ctx.font = '80px "Segoe UI", fantasy';
        ctx.fillText('MIKE EM BUSCA DO', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 100);
        ctx.font = '100px "Segoe UI", fantasy';
        ctx.fillStyle = '#ffc300';
        ctx.fillText('CHARUTO PERDIDO', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2);
    }

    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#f1faee';
    ctx.lineWidth = 4;
    ctx.fillStyle = '#1d3557';
    ctx.font = '40px sans-serif';
    
    if (savedGameState) {
        // Continue Button
        let btn = continueButton;
        ctx.fillStyle = btn.isHovered ? '#e63946' : '#a8dadc';
        ctx.fillRect(btn.x, btn.y, btn.width, btn.height);
        ctx.strokeRect(btn.x, btn.y, btn.width, btn.height);
        ctx.fillStyle = '#1d3557';
        ctx.fillText('CONTINUAR', SCREEN_WIDTH / 2, btn.y + btn.height / 2);
        
        // New Game Button
        btn = newGameButton;
        ctx.fillStyle = btn.isHovered ? '#c9ada7' : '#9a8c98';
        ctx.fillRect(btn.x, btn.y, btn.width, btn.height);
        ctx.strokeRect(btn.x, btn.y, btn.width, btn.height);
        ctx.fillStyle = '#1d3557';
        ctx.font = '30px sans-serif';
        ctx.fillText('NOVO JOGO', SCREEN_WIDTH / 2, btn.y + btn.height / 2);
    } else {
        const btn = startButton;
        ctx.fillStyle = btn.isHovered ? '#e63946' : '#a8dadc';
        ctx.fillRect(btn.x, btn.y, btn.width, btn.height);
        ctx.strokeRect(btn.x, btn.y, btn.width, btn.height);
        ctx.fillStyle = '#1d3557';
        ctx.font = '40px sans-serif';
        ctx.fillText('INICIAR JOGO', SCREEN_WIDTH / 2, btn.y + btn.height / 2);
    }

    ctx.fillStyle = 'white';
    ctx.font = '20px sans-serif';
    if (isMobile) {
        ctx.fillText('Use os controles na tela para jogar', SCREEN_WIDTH / 2, SCREEN_HEIGHT - 65);
    } else {
        ctx.fillText('Controles: Setas ou Numpad (8,5,4,6) para mover, Espaço ou Numpad 2 para atirar', SCREEN_WIDTH / 2, SCREEN_HEIGHT - 80);
        ctx.fillText('M (mapa), B (loja)', SCREEN_WIDTH / 2, SCREEN_HEIGHT - 50);
    }
}

function drawGameOver() {
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e63946';
    ctx.font = '100px sans-serif';
    ctx.fillText('FIM DE JOGO', SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2);
    ctx.fillStyle = 'white';
    ctx.font = '30px sans-serif';
    ctx.fillText(`Você chegou ao nível ${level}`, SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 + 60);
    ctx.font = '20px sans-serif';
    ctx.fillText('Retornando ao menu...', SCREEN_WIDTH / 2, SCREEN_HEIGHT - 50);
}

function drawLevelTransition() {
     ctx.fillStyle = `rgba(0,0,0, ${transitionAlpha})`;
     ctx.fillRect(0,0,SCREEN_WIDTH, SCREEN_HEIGHT);
     
     if(transitionDirection === 'out') {
        transitionAlpha -= 0.02;
        if(transitionAlpha < 0) {
            transitionAlpha = 0;
            transitionDirection = 'none';
        }
     } else if (transitionDirection === 'in') {
        transitionAlpha += 0.02;
        if(transitionAlpha > 1) {
            transitionAlpha = 1;
        }
     } else if (gameState === 'levelTransition') {
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(0,0,SCREEN_WIDTH, SCREEN_HEIGHT);
        ctx.textAlign = 'center';
        ctx.fillStyle = 'white';
        ctx.font = '60px sans-serif';
        ctx.fillText(`Nível ${level} Completo!`, SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 40);
        ctx.font = '40px sans-serif';
        ctx.fillText(`Prepare-se para o Nível ${level + 1}`, SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 + 40);
     }
}

function draw() {
    ctx.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
    switch (gameState) {
        case 'menu':
            drawMenu();
            break;
        case 'playing':
            drawGame();
            break;
        case 'gameOver':
            if (player) drawGame();
            drawGameOver();
            break;
        case 'levelTransition':
            if (player && world && camera) { // Prevent drawing before initialization
                drawGame();
            }
            drawLevelTransition();
            break;
    }
    
    // Draw overlays on top of game state
    if (mapOpenProgress > 0) drawMap();
    if (shopOpenProgress > 0) drawShop();
    drawUiAnimations();

    if (gameState === 'playing') drawTouchControls();

    if (isPaused) drawPauseMenu();

    if(transitionDirection !== 'none' && (gameState === 'gameOver' || gameState === 'playing' || gameState === 'menu')) {
        drawLevelTransition();
    }
}

// --- INITIALIZATION & GAME LOOP ---

function gameLoop() {
    update();
    draw();
    requestAnimationFrame(gameLoop);
}

function initMenu() {
    gameState = 'menu';
    isPaused = false;
    pauseMenuState = 'none';
    transitionDirection = 'out';
    transitionAlpha = 1.0;
    menuWorld = new World();
    menuCamera = new Camera();
    menuCamera.x = (WORLD_WIDTH - SCREEN_WIDTH) / 2;
    menuCamera.y = (WORLD_HEIGHT - SCREEN_HEIGHT) / 2;
    menuParticles = [];
    for(let i=0; i<50; i++) {
        const p = new Particle(Math.random() * SCREEN_WIDTH, Math.random() * SCREEN_HEIGHT, '#fff');
        p.size = Math.random() * 3 + 1;
        menuParticles.push(p);
    }
}

// --- EVENT LISTENERS ---

function handlePointerDown(mouseX: number, mouseY: number) {
    soundManager.init();

    // If map is open, any click/tap closes it.
    if (gameState === 'playing' && isMapView) {
        isMapView = false;
        return;
    }

    if (gameState === 'menu') {
        if (isPaused && pauseMenuState === 'new_game_confirm') {
            if (mouseX > confirmExitButton.x && mouseX < confirmExitButton.x + confirmExitButton.width &&
                mouseY > confirmExitButton.y && mouseY < confirmExitButton.y + confirmExitButton.height) {
                savedGameState = null;
                isPaused = false;
                pauseMenuState = 'none';
                setupLevel(1);
            }
            if (mouseX > cancelExitButton.x && mouseX < cancelExitButton.x + cancelExitButton.width &&
                mouseY > cancelExitButton.y && mouseY < cancelExitButton.y + cancelExitButton.height) {
                isPaused = false;
                pauseMenuState = 'none';
            }
            return;
        }

        if (savedGameState) {
            if (mouseX > continueButton.x && mouseX < continueButton.x + continueButton.width &&
                mouseY > continueButton.y && mouseY < continueButton.y + continueButton.height) {
                setupLevel(savedGameState.level, savedGameState.playerData);
            }
            if (mouseX > newGameButton.x && mouseX < newGameButton.x + newGameButton.width &&
                mouseY > newGameButton.y && mouseY < newGameButton.y + newGameButton.height) {
                isPaused = true;
                pauseMenuState = 'new_game_confirm';
            }
        } else {
             if (mouseX > startButton.x && mouseX < startButton.x + startButton.width &&
                mouseY > startButton.y && mouseY < startButton.y + startButton.height) {
                setupLevel(1);
            }
        }
    } else if (gameState === 'playing') {
        if (isPaused && pauseMenuState === 'exit_confirm') {
            if (mouseX > confirmExitButton.x && mouseX < confirmExitButton.x + confirmExitButton.width &&
                mouseY > confirmExitButton.y && mouseY < confirmExitButton.y + confirmExitButton.height) {
                savedGameState = {
                    playerData: {
                        maxHealth: player.maxHealth,
                        health: player.health,
                        lives: player.lives,
                        coins: player.coins,
                        hasGanjaCompass: player.hasGanjaCompass,
                        hasCoinDoubler: player.hasCoinDoubler,
                    },
                    level: level,
                };
                initMenu();
            }
            if (mouseX > cancelExitButton.x && mouseX < cancelExitButton.x + cancelExitButton.width &&
                mouseY > cancelExitButton.y && mouseY < cancelExitButton.y + cancelExitButton.height) {
                isPaused = false;
                pauseMenuState = 'none';
            }
            return;
        }
        
        if (!isMobile && mouseX > exitButton.x && mouseX < exitButton.x + exitButton.width &&
            mouseY > exitButton.y && mouseY < exitButton.y + exitButton.height) {
            isPaused = true;
            pauseMenuState = 'exit_confirm';
        }

        if (isMobile) {
            if (mouseX > mobileMapButton.x && mouseX < mobileMapButton.x + mobileMapButton.width &&
                mouseY > mobileMapButton.y && mouseY < mobileMapButton.y + mobileMapButton.height) {
                if(shopOpenProgress === 0) isMapView = !isMapView;
                return;
            }
            if (mouseX > mobileShopButton.x && mouseX < mobileShopButton.x + mobileShopButton.width &&
                mouseY > mobileShopButton.y && mouseY < mobileShopButton.y + mobileShopButton.height) {
                if(mapOpenProgress === 0) isShopOpen = !isShopOpen;
                return;
            }
        }

        if (isShopOpen) {
            const ease = (t: number) => 1-(--t)*t*t*t;
            const easedProgress = ease(shopOpenProgress);
            const panelHeight = 600;
            const panelY = -panelHeight + (SCREEN_HEIGHT/2 - panelHeight/2 + panelHeight) * easedProgress;

            const buyHeartY = buyHeartButton.y;
            const buyCompassY = buyCompassButton.y;
            const buySornasY = buySornasButton.y;
            const buyDoublerY = buyDoublerButton.y;
            const backButtonY = backButton.y;

            if (mouseX > buyHeartButton.x && mouseX < buyHeartButton.x + buyHeartButton.width &&
                mouseY > buyHeartY && mouseY < buyHeartY + buyHeartButton.height) {
                if (player.coins >= 100 && player.maxHealth < 5) {
                    player.coins -= 100;
                    player.maxHealth++;
                    player.health = player.maxHealth;
                    soundManager.play('purchase');
                    uiAnimations.push({
                        text: "+1 ♥",
                        x: buyHeartButton.x + buyHeartButton.width / 2,
                        y: buyHeartY,
                        life: 60,
                        maxLife: 60
                    });
                } else {
                    soundManager.play('purchaseFailed');
                }
            }
            
            if (mouseX > buyCompassButton.x && mouseX < buyCompassButton.x + buyCompassButton.width &&
                mouseY > buyCompassY && mouseY < buyCompassY + buyCompassButton.height) {
                if (!player.hasGanjaCompass && player.coins >= 200) {
                    player.coins -= 200;
                    player.hasGanjaCompass = true;
                    soundManager.play('purchase');
                    spawnCharutoPerdido();
                    soundManager.play('questUpdate');
                    
                    uiAnimations.push({
                        text: "Bússola Comprada!",
                        x: buyCompassButton.x + buyCompassButton.width / 2,
                        y: buyCompassY,
                        life: 90,
                        maxLife: 90
                    });
                    uiAnimations.push({
                        text: "O Charuto apareceu no mapa!",
                        x: SCREEN_WIDTH / 2,
                        y: SCREEN_HEIGHT / 2,
                        life: 120,
                        maxLife: 120
                    });

                } else {
                    soundManager.play('purchaseFailed');
                }
            }
            
            if (mouseX > buySornasButton.x && mouseX < buySornasButton.x + buySornasButton.width &&
                mouseY > buySornasY && mouseY < buySornasY + buySornasButton.height) {
                if (!player.hasTioSornasForLevel && player.coins >= 300) {
                    player.coins -= 300;
                    player.hasTioSornasForLevel = true;
                    tioSornas = new Companion(player.x, player.y - 50);
                    soundManager.play('purchase');
                    for (let k = 0; k < 20; k++) {
                        particles.push(new Particle(player.x, player.y - 50, '#457b9d'));
                    }
                    uiAnimations.push({
                        text: "Tio Sornas se juntou!",
                        x: buySornasButton.x + buySornasButton.width / 2,
                        y: buySornasY,
                        life: 90,
                        maxLife: 90
                    });
                } else {
                    soundManager.play('purchaseFailed');
                }
            }

            if (mouseX > buyDoublerButton.x && mouseX < buyDoublerButton.x + buyDoublerButton.width &&
                mouseY > buyDoublerY && mouseY < buyDoublerY + buyDoublerButton.height) {
                if (!player.hasCoinDoubler && player.coins >= 100) {
                    player.coins -= 100;
                    player.hasCoinDoubler = true;
                    soundManager.play('purchase');
                    uiAnimations.push({
                        text: "Moedas em Dobro!",
                        x: buyDoublerButton.x + buyDoublerButton.width / 2,
                        y: buyDoublerY,
                        life: 90,
                        maxLife: 90
                    });
                } else {
                    soundManager.play('purchaseFailed');
                }
            }

            if (mouseX > backButton.x && mouseX < backButton.x + backButton.width &&
                mouseY > backButtonY && mouseY < backButtonY + backButton.height) {
                isShopOpen = false;
            }
        }
    }
}

window.addEventListener('keydown', (e) => {
    if (isMobile) return;
    const keyMap: {[key: string]: string} = {
        'Numpad8': '8', 'Numpad5': '5', 'Numpad4': '4', 'Numpad6': '6', 'Numpad2': '2',
        'ArrowUp': '8', 'ArrowDown': '5', 'ArrowLeft': '4', 'ArrowRight': '6', 'Space': '2',
    };
    const mappedKey = keyMap[e.code];
    if (mappedKey) {
        keys[mappedKey] = true;
        e.preventDefault();
    }
    
    if (gameState === 'playing' && !isPaused) {
        if (e.key.toLowerCase() === 'm' && shopOpenProgress === 0) {
            isMapView = !isMapView;
        }
        if (e.key.toLowerCase() === 'b' && mapOpenProgress === 0) {
            isShopOpen = !isShopOpen;
        }
    }
});

window.addEventListener('keyup', (e) => {
    if (isMobile) return;
    const keyMap: {[key: string]: string} = {
        'Numpad8': '8', 'Numpad5': '5', 'Numpad4': '4', 'Numpad6': '6', 'Numpad2': '2',
        'ArrowUp': '8', 'ArrowDown': '5', 'ArrowLeft': '4', 'ArrowRight': '6', 'Space': '2',
    };
    const mappedKey = keyMap[e.code];
    if (mappedKey) {
        keys[mappedKey] = false;
        e.preventDefault();
    }
});

canvas.addEventListener('click', (e) => {
    if (isMobile) return; // Handled by touch events on mobile
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    handlePointerDown(mouseX, mouseY);
});

canvas.addEventListener('mousemove', (e) => {
    if (isMobile) return;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    let needsRedraw = false;
    
    if (gameState === 'menu') {
        if (isPaused && pauseMenuState === 'new_game_confirm') {
            const confirmHover = (mouseX > confirmExitButton.x && mouseX < confirmExitButton.x + confirmExitButton.width && mouseY > confirmExitButton.y && mouseY < confirmExitButton.y + confirmExitButton.height);
            const cancelHover = (mouseX > cancelExitButton.x && mouseX < cancelExitButton.x + cancelExitButton.width && mouseY > cancelExitButton.y && mouseY < cancelExitButton.y + cancelExitButton.height);
            if (confirmExitButton.isHovered !== confirmHover || cancelExitButton.isHovered !== cancelHover) {
                confirmExitButton.isHovered = confirmHover;
                cancelExitButton.isHovered = cancelHover;
                needsRedraw = true;
            }
        } else if (savedGameState) {
            const continueHover = (mouseX > continueButton.x && mouseX < continueButton.x + continueButton.width && mouseY > continueButton.y && mouseY < continueButton.y + continueButton.height);
            const newGameHover = (mouseX > newGameButton.x && mouseX < newGameButton.x + newGameButton.width && mouseY > newGameButton.y && mouseY < newGameButton.y + newGameButton.height);
            if (continueButton.isHovered !== continueHover || newGameButton.isHovered !== newGameHover) {
                continueButton.isHovered = continueHover;
                newGameButton.isHovered = newGameHover;
                needsRedraw = true;
            }
        } else {
            const startHover = (mouseX > startButton.x && mouseX < startButton.x + startButton.width && mouseY > startButton.y && mouseY < startButton.y + startButton.height);
            if(startButton.isHovered !== startHover) {
                startButton.isHovered = startHover;
                needsRedraw = true;
            }
        }
    } else if (gameState === 'playing') {
        if (isPaused && pauseMenuState === 'exit_confirm') {
            const confirmHover = (mouseX > confirmExitButton.x && mouseX < confirmExitButton.x + confirmExitButton.width && mouseY > confirmExitButton.y && mouseY < confirmExitButton.y + confirmExitButton.height);
            const cancelHover = (mouseX > cancelExitButton.x && mouseX < cancelExitButton.x + cancelExitButton.width && mouseY > cancelExitButton.y && mouseY < cancelExitButton.y + cancelExitButton.height);
            if (confirmExitButton.isHovered !== confirmHover || cancelExitButton.isHovered !== cancelHover) {
                confirmExitButton.isHovered = confirmHover;
                cancelExitButton.isHovered = cancelHover;
                needsRedraw = true;
            }
        } else if (isShopOpen) {
             const ease = (t: number) => 1-(--t)*t*t*t;
            const easedProgress = ease(shopOpenProgress);
            const panelHeight = 500;
            const panelY = -panelHeight + (SCREEN_HEIGHT/2 - panelHeight/2 + panelHeight) * easedProgress;
            
            const currentBuyHeartY = buyHeartButton.y;
            const currentBuyCompassY = buyCompassButton.y;
            const currentBuySornasY = buySornasButton.y;
            const currentBuyDoublerY = buyDoublerButton.y;
            const currentBackButtonY = backButton.y;

            const buyHeartHover = (mouseX > buyHeartButton.x && mouseX < buyHeartButton.x + buyHeartButton.width && mouseY > currentBuyHeartY && mouseY < currentBuyHeartY + buyHeartButton.height);
            const compassHover = (mouseX > buyCompassButton.x && mouseX < buyCompassButton.x + buyCompassButton.width && mouseY > currentBuyCompassY && mouseY < currentBuyCompassY + buyCompassButton.height);
            const sornasHover = (mouseX > buySornasButton.x && mouseX < buySornasButton.x + buySornasButton.width && mouseY > currentBuySornasY && mouseY < currentBuySornasY + buySornasButton.height);
            const doublerHover = (mouseX > buyDoublerButton.x && mouseX < buyDoublerButton.x + buyDoublerButton.width && mouseY > currentBuyDoublerY && mouseY < currentBuyDoublerY + buyDoublerButton.height);
            const backHover = (mouseX > backButton.x && mouseX < backButton.x + backButton.width && mouseY > currentBackButtonY && mouseY < currentBackButtonY + backButton.height);

            if(buyHeartButton.isHovered !== buyHeartHover || backButton.isHovered !== backHover || buyCompassButton.isHovered !== compassHover || buySornasButton.isHovered !== sornasHover || buyDoublerButton.isHovered !== doublerHover) {
                buyHeartButton.isHovered = buyHeartHover;
                buyCompassButton.isHovered = compassHover;
                buySornasButton.isHovered = sornasHover;
                buyDoublerButton.isHovered = doublerHover;
                backButton.isHovered = backHover;
                needsRedraw = true;
            }
        } else {
            const exitHover = (mouseX > exitButton.x && mouseX < exitButton.x + exitButton.width && mouseY > exitButton.y && mouseY < exitButton.y + exitButton.height);
            if(exitButton.isHovered !== exitHover) {
                exitButton.isHovered = exitHover;
                needsRedraw = true;
            }
        }
    }
    if(needsRedraw) draw();
});

// --- MOBILE TOUCH CONTROLS ---

function updateStick(stick: typeof moveStick, touchX: number, touchY: number, vector: {x: number, y: number}) {
    const dx = touchX - stick.baseX;
    const dy = touchY - stick.baseY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance > stick.radius) {
        // Constrain knob to the edge of the base circle
        stick.knobX = stick.baseX + (dx / distance) * stick.radius;
        stick.knobY = stick.baseY + (dy / distance) * stick.radius;
    } else {
        // Knob is inside the circle
        stick.knobX = touchX;
        stick.knobY = touchY;
    }

    // Update the vector for the player logic
    vector.x = stick.knobX - stick.baseX;
    vector.y = stick.knobY - stick.baseY;
}

function handleTouchStart(e: TouchEvent) {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    
    for (const touch of Array.from(e.changedTouches)) {
        const touchX = (touch.clientX - rect.left) * (SCREEN_WIDTH / rect.width);
        const touchY = (touch.clientY - rect.top) * (SCREEN_HEIGHT / rect.height);
        
        // Let handlePointerDown manage menu clicks and map/shop buttons
        handlePointerDown(touchX, touchY);

        if (gameState !== 'playing' || isPaused || isMapView || isShopOpen) continue;

        // Move stick activation
        const moveStickDx = touchX - moveStick.baseX;
        const moveStickDy = touchY - moveStick.baseY;
        if (Math.sqrt(moveStickDx * moveStickDx + moveStickDy * moveStickDy) < moveStick.radius + 40 && moveStick.touchId === -1) {
            moveStick.active = true;
            moveStick.touchId = touch.identifier;
            updateStick(moveStick, touchX, touchY, moveVector);
            continue;
        }

        // Aim stick activation
        const aimStickDx = touchX - aimStick.baseX;
        const aimStickDy = touchY - aimStick.baseY;
        if (Math.sqrt(aimStickDx * aimStickDx + aimStickDy * aimStickDy) < aimStick.radius + 40 && aimStick.touchId === -1) {
            aimStick.active = true;
            aimStick.touchId = touch.identifier;
            updateStick(aimStick, touchX, touchY, aimVector);
            continue;
        }
    }
}

function handleTouchMove(e: TouchEvent) {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();

    for (const touch of Array.from(e.changedTouches)) {
        const touchX = (touch.clientX - rect.left) * (SCREEN_WIDTH / rect.width);
        const touchY = (touch.clientY - rect.top) * (SCREEN_HEIGHT / rect.height);
            
        if (touch.identifier === moveStick.touchId) {
            updateStick(moveStick, touchX, touchY, moveVector);
        } else if (touch.identifier === aimStick.touchId) {
            updateStick(aimStick, touchX, touchY, aimVector);
        }
    }
}

function handleTouchEnd(e: TouchEvent) {
    e.preventDefault();
    for (const touch of Array.from(e.changedTouches)) {
        // Move stick deactivation
        if (touch.identifier === moveStick.touchId) {
            moveStick.active = false;
            moveStick.touchId = -1;
            moveVector.x = 0;
            moveVector.y = 0;
            moveStick.knobX = moveStick.baseX;
            moveStick.knobY = moveStick.baseY;
        }

        // Aim stick deactivation
        if (touch.identifier === aimStick.touchId) {
            aimStick.active = false;
            aimStick.touchId = -1;
            aimVector.x = 0;
            aimVector.y = 0;
            aimStick.knobX = aimStick.baseX;
            aimStick.knobY = aimStick.baseY;
        }
    }
}

canvas.addEventListener('touchstart', handleTouchStart);
canvas.addEventListener('touchmove', handleTouchMove);
canvas.addEventListener('touchend', handleTouchEnd);
canvas.addEventListener('touchcancel', handleTouchEnd);

initMenu();
gameLoop();