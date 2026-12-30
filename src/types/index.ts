export const SCHEMA_VERSION = 1;

export type AppRoute = 'hub' | 'table' | 'builder' | 'gm-chat' | 'api-settings';

export type CampaignSubTab =
  | 'play'
  | 'overview'
  | 'characters'
  | 'chronicle'
  | 'world'
  | 'map'
  | 'settings';

export type ChronicleTab =
  | 'sessions'
  | 'memory'
  | 'factions'
  | 'rumors'
  | 'stitch'
  | 'saves'
  | 'gallery';

export type ProviderPreset = 'gemini' | 'deepseek' | 'openrouter' | 'groq' | 'custom';

export interface ApiProfile {
  id: string;
  name: string;
  preset: ProviderPreset;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  temperature: number;
  maxTokens: number;
  enabled: boolean;
  priority: number;
}

export type ImageApiProvider = 'gemini' | 'openai_compatible';

export interface ImageApiConfig {
  enabled: boolean;
  provider: ImageApiProvider;
  useActiveKey: boolean;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  size: '1024x1024' | '1024x1792' | '1792x1024';
}

export interface ApiSettings {
  profiles: ApiProfile[];
  activeProfileId: string;
  useProxy: boolean;
  fallbackEnabled: boolean;
  useCustomGmProfile: boolean;
  gmProfileId: string;
  allowMockFallback: boolean;
  imageApiConfig?: ImageApiConfig;
}

export type ThemeId = 'noir' | 'parchment' | 'nordic' | 'light';
export type FontId = 'serif' | 'lora' | 'sans';
export type ColumnWidthId = 'narrow' | 'medium' | 'wide';
export type RomanceLevel = 'off' | 'medium' | 'on';

export interface ReadingSettings {
  theme: ThemeId;
  font: FontId;
  fontSize: number;
  columnWidth: ColumnWidthId;
  showBackdrops: boolean;
  showPortraits: boolean;
  highlightNames: boolean;
  suggestReplies: boolean;
  romanceLevel: RomanceLevel;
  romanceScenesMode?: RomanceLevel;
}

export type EquipmentSlotKey =
  | 'head'
  | 'trinkets'
  | 'outer'
  | 'torso'
  | 'hands'
  | 'under'
  | 'legs'
  | 'feet'
  | 'held';

export type InstructionTargetAgent = 'judge' | 'narrator' | 'wounds' | 'states';
export type InstructionLifecycle = 'equipped' | 'inventory' | 'effect' | 'until_hit' | 'combat_end';

export interface AgentInstruction {
  id: string;
  targetAgent: InstructionTargetAgent;
  instruction: string;
  lifecycle: InstructionLifecycle;
  remainingUses?: number;
  sourceName?: string;
}

export interface DamageModifier {
  id: string;
  damageType: string;
  mode: 'shift' | 'multiplier';
  value: number;
}

export type ItemCategory = 'weapon' | 'armor' | 'accessory' | 'consumable' | 'other';

export interface GmBalanceReview {
  status: CustomWorldParamReviewStatus;
  reason?: string;
  suggestedName?: string;
  suggestedDescription?: string;
  suggestedModifier?: string;
  suggestedCost?: string;
  appliedAdjustment?: boolean;
}

export interface EquipmentItem {
  id: string;
  name: string;
  slot: EquipmentSlotKey;
  description: string;
  modifier?: string;
  damageModifiers?: DamageModifier[];
  instructions?: AgentInstruction[];
  itemCategory?: ItemCategory;
  quantity?: number;
  weight?: number;
  isCustom?: boolean;
  gmReview?: GmBalanceReview;
}

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'cursed';

export interface InventoryItem {
  id: string;
  name: string;
  slot: EquipmentSlotKey;
  itemCategory?: ItemCategory;
  quantity: number;
  rarity?: string;
  description: string;
  modifier?: string;
  statBonuses?: Record<string, number>;
  tags?: string[];
  isSecret?: boolean;
}

export interface WorldStatDef {
  key: string;
  name: string;
  min: number;
  max: number;
  defaultValue: number;
  description: string;
}

export interface WorldSkillDef {
  key: string;
  name: string;
  statKey: string;
  description: string;
}

export interface WorldResourceDef {
  key: string;
  name: string;
  unit: string;
  min: number;
  max: number;
  initial: number;
  description: string;
}

export type AbilityCooldownType = 'none' | 'combat' | 'scene' | 'day' | 'turns';
export type TechniqueType = 'attack' | 'defense' | 'support' | 'passive' | 'aoe';

export type AbilityKind = 'active' | 'passive' | 'technique' | 'domain' | 'vow';

export interface AbilityResourceCost {
  resource: string;
  amount: number;
  mode: 'onActivate' | 'perTurn';
}

export interface AbilityActivation {
  trigger?: string;
  range?: string;
  cooldown?: string;
  checkStat?: string;
}

export interface AbilityEntry {
  id: string;
  name: string;
  kind: AbilityKind;
  tier?: string;
  school?: string;
  resourceCost?: AbilityResourceCost;
  activation?: AbilityActivation;
  effectSummary: string;
  drawbacks?: string;
  isSecret?: boolean;
  cooldownRemaining?: number;
}

export interface AbilityUpdate {
  targetName?: string;
  abilityId?: string;
  abilityName?: string;
  resourceSpend?: number;
  cooldownRemaining?: number;
  newTier?: string;
  awakened?: boolean;
  sideEffect?: string;
  reason?: string;
}

export interface CharacterFieldVisibility {
  visibleFields: string[];
  secretFields: string[];
  respectIsSecret: boolean;
}

export interface CharacterBlueprint {
  creationSchema: WorldCreationSchema;
  starterSheet?: Partial<CharacterProfile>;
  abilityCatalog: AbilityEntry[];
  fieldVisibility: CharacterFieldVisibility;
}

export interface WorldExportPayload {
  schemaVersion: number;
  kind: 'banshee_world_schema';
  exportedAt: string;
  world: WorldSchema;
  characterBlueprint: CharacterBlueprint;
}

export interface WorldTechniqueDef {
  id: string;
  name: string;
  category: string;
  cost: string;
  description: string;
  icon?: string;
  judgeEffect?: string;
  narratorNote?: string;
  shortLine?: string;
  checkStat?: string;
  checkSkill?: string;
  rollBonus?: string;
  sceneBonus?: string;
  isCustom?: boolean;
  cooldownType?: AbilityCooldownType;
  cooldownTurns?: number;
  cooldownRemaining?: number;
  instantEffect?: boolean;
  instantEffectName?: string;
  isAoe?: boolean;
  techniqueType?: TechniqueType;
  tags?: string[];
  damageModifier?: string;
  gmReview?: GmBalanceReview;
  kind?: AbilityKind;
  tier?: string;
  school?: string;
  resourceCost?: AbilityResourceCost;
  activation?: AbilityActivation;
  effectSummary?: string;
  drawbacks?: string;
  isSecret?: boolean;
}

export interface WorldParamGroup {
  key: string;
  label: string;
  description: string;
  options: { id: string; label: string; summary: string; bonus?: string }[];
}

export interface WorldQuestTemplate {
  id: string;
  title: string;
  hook: string;
  difficulty: 'Низкая' | 'Средняя' | 'Высокая';
}

export type CustomWorldParamReviewStatus =
  | 'unverified'
  | 'approved'
  | 'adjusted'
  | 'rejected';

export interface CustomWorldParamEntry {
  groupKey: string;
  groupLabel: string;
  name: string;
  description: string;
  bonus?: string;
  status: CustomWorldParamReviewStatus;
  reviewReason?: string;
  suggestedName?: string;
  suggestedDescription?: string;
  suggestedBonus?: string;
  appliedAdjustment?: boolean;
}

export interface StatMasteryTier {
  min: number;
  max: number;
  label: string;
  description: string;
}

export interface CreationOptionDef {
  id: string;
  name: string;
  description: string;
  deltaStats?: Record<string, number>;
  deltaSkills?: Record<string, number>;
  tags?: string[];
  items?: EquipmentItem[];
  drawback?: string;
  isCustom?: boolean;
}

export interface WorldCreationSchema {
  stats: WorldStatDef[];
  statTiers: StatMasteryTier[];
  skills: WorldSkillDef[];
  origins: CreationOptionDef[];
  combatStyles: CreationOptionDef[];
  weaknesses: CreationOptionDef[];
  profileZones: { id: string; label: string; placeholder?: string }[];
}

export interface SmartDiceRoll {
  formula: '1d100';
  value: number;
  target: number;
  success: boolean;
  reason: string;
}

export interface PowerTierDef {
  id: string;
  name: string;
  description: string;
  d100Modifier: number; // relative modifier guideline vs weaker/stronger foe
}

export interface PowerSystemConfig {
  coreName: string;
  resourceName: string;
  cost: string;
  restrictions: string;
  activationMethods: string;
  rareExceptions: string;
  scaleRule: string; // How power tier differences affect D100 checks
  tiers: PowerTierDef[];
}

export interface CurrencyDef {
  id: string;
  name: string;
  unit: string;
  description: string;
  isRare?: boolean;
}

export interface WorldEconomyConfig {
  currencies: CurrencyDef[];
  debtRule: string;
  tradeNotes: string;
}

export interface BindingVowDef {
  id: string;
  title: string;
  rule: string;
  penalty: string;
  severity: 'minor' | 'major' | 'fatal';
  active?: boolean;
}

export interface WorldExtensionBlock {
  id: string;
  key: string;
  title: string;
  category: string;
  isSecret: boolean;
  content: string;
  keywords?: string[];
}

export interface WorldCultureConfig {
  titles: string;
  taboos: string;
  outsiderAndMutationStance: string;
  dailyLifeNotes: string;
}

export type CanonMode = 'parallel_canon' | 'free_remix';

export type CodexStage = 'early' | 'mid' | 'late' | 'manga' | 'ln';
export type CodexCharacterRole = CharacterImportance | 'notable';
export type NpcSpawnMode = 'in_world' | 'start_location' | 'party';

export interface CodexProfileZone {
  id: string;
  label: string;
  value: string;
  isSecret?: boolean;
}

export interface CodexCharacterEntry {
  id: string;
  name: string;
  aliases?: string[];
  title: string;
  role: CodexCharacterRole;
  stage: CodexStage;
  gender?: string;
  species?: string;
  statusAtStart: string;
  ageAtStart?: number;
  birthYear?: number;
  birthMonthIndex?: number;
  birthDay?: number;
  npcMilestones?: NpcMilestone[];
  defaultLocation?: string;
  appearance?: string;
  personality?: string;
  bio?: string;
  speechStyle?: string;
  hiddenGoals?: string;
  scheduleSummary?: string;
  familySummary?: string;
  profileZones?: CodexProfileZone[];
  stats?: Record<string, number>;
  skills?: Record<string, number>;
  techniques?: string[];
  abilities?: AbilityEntry[];
  items?: string[];
  inventory?: InventoryItem[];
  isVirgin?: boolean;
  partnersCount?: number;
  sexualHistoryNote?: string;
  sexualHistorySecret?: boolean;
  bodyMeasurements?: BodyMeasurements;
  woundStatus?: WoundStage;
  woundSlots?: WoundSlots;
  relations?: { targetName: string; facets: string[]; note?: string; isSecret?: boolean }[];
  discovered?: boolean;
  spawnMode?: NpcSpawnMode;
  availableFromDate?: number;
  spoilerArc?: string;
  isSecret?: boolean;
  lockRelations?: boolean;
}

export type CodexCharacter = CodexCharacterEntry;
export type WorldNpcDraft = CodexCharacterEntry;

export type LoreEntryCategory = 'mechanic' | 'school' | 'artifact' | 'rule' | 'other';

export interface WorldLoreEntry {
  id: string;
  title: string;
  category: LoreEntryCategory;
  content: string;
  spoilerArc?: string;
  keywords?: string[];
  isSecret?: boolean;
}

export interface WorldStartBookmark {
  id: string;
  label: string;
  description: string;
  year: number;
  monthIndex: number;
  day: number;
  hour: number;
  dateOrder: number;
  freeStart?: boolean;
  locationName?: string;
}

export type TimelineEventStatus =
  | 'locked_future'
  | 'active'
  | 'resolved_canon'
  | 'shifted'
  | 'mutated'
  | 'cancelled';

export interface TimelineEvent {
  id: string;
  title: string;
  description: string;
  dateOrder: number;
  arc: string;
  participants: string[];
  canonWeight: number; // default ~0.9 (0..1)
  status?: TimelineEventStatus;
  year?: number;
  monthIndex?: number;
  day?: number;
  locationName?: string;
}

export type CharacterSheetTab = 'who' | 'family' | 'form' | 'items' | 'abilities' | 'life';

export type EvolutionSource = 'canon_milestone' | 'time_skip' | 'ai_recap';

export interface NpcMilestoneInventoryDelta {
  add?: InventoryItem[];
  removeNames?: string[];
}

export interface NpcMilestone {
  id: string;
  title: string;
  triggerYear?: number;
  triggerMonthIndex?: number;
  triggerDay?: number;
  dateOrder?: number;
  canonWeight: number; // 0..1
  stage?: CodexStage;
  newTitle?: string;
  newStatus?: string;
  addAbilities?: AbilityEntry[];
  removeAbilityNames?: string[];
  inventoryDelta?: NpcMilestoneInventoryDelta;
  statDeltas?: Record<string, number>;
  note?: string;
  isSecret?: boolean;
}

export interface CharacterEvolutionRevertSnapshot {
  title?: string;
  notes?: string;
  age?: number;
  techniques?: WorldTechniqueDef[];
  inventory?: EquipmentItem[];
  stats?: Record<string, number>;
  appliedMilestoneIds?: string[];
}

export interface CharacterChronologyEntry {
  id: string;
  dateLabel: string;
  note: string;
  source?: string;
  evolutionSource?: EvolutionSource;
  milestoneId?: string;
  reason?: string;
  revertSnapshot?: CharacterEvolutionRevertSnapshot;
  reverted?: boolean;
}

export interface MediaAttachment {
  id: string;
  indexedDbKey?: string;
  url?: string;
  kind: 'hero' | 'npc' | 'scene';
  targetId?: string;
  targetName?: string;
  prompt: string;
  negativePrompt?: string;
  providerLabel?: string;
  createdAt: string;
}

export interface WorldSchema {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  description: string;
  backdropUrl: string;
  accentTone: string;
  calendarName: string;
  months: string[];
  worldParams: WorldParamGroup[];
  stats: WorldStatDef[];
  statPointsBudget: number;
  maxStatCap?: number;
  skills: WorldSkillDef[];
  skillPointsBudget: number;
  equipmentOptions: Record<EquipmentSlotKey, EquipmentItem[]>;
  resources: WorldResourceDef[];
  techniques: WorldTechniqueDef[];
  startingQuests: WorldQuestTemplate[];
  defaultLocation: string;
  creationSchema?: WorldCreationSchema;
  powerSystem?: PowerSystemConfig;
  economy?: WorldEconomyConfig;
  vows?: BindingVowDef[];
  worldExtensions?: WorldExtensionBlock[];
  culture?: WorldCultureConfig;
  canonMode?: CanonMode;
  canonNotes?: string;
  artStyle?: string;
  negativePrompt?: string;
  isCustom?: boolean;
  tone?: string;
  currencyName?: string;
  startingYear?: number;
  startingDay?: number;
  startingHour?: number;
  startingMinute?: number;
  startingWeather?: string;
  startingLocations?: WorldLocation[];
  startingFactions?: FactionState[];
  startingEffects?: StatusEffect[];
  defaultModules?: Partial<CampaignModules>;
  agentRules?: string;
  codexCharacters?: CodexCharacterEntry[];
  loreEntries?: WorldLoreEntry[];
  startBookmarks?: WorldStartBookmark[];
  timelineEvents?: TimelineEvent[];
  calendarEvents?: WorldCalendarEvent[];
  characterBlueprint?: CharacterBlueprint;
  updatedAt?: string;
}

export type WorldConfig = WorldSchema;

export type WoundStage = 'healthy' | 'scratch' | 'wound' | 'severe';

export interface QuestRecord {
  id: string;
  title: string;
  description: string;
  status: 'active' | 'completed' | 'failed';
  progress: string;
}

export type ResourceRecoveryRule = 'manual' | 'turn' | 'rest' | 'daily';

export interface ResourceState {
  key: string;
  name: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  color?: string;
  icon?: string;
  recoveryRule?: ResourceRecoveryRule;
  isCustom?: boolean;
  gmReview?: GmBalanceReview;
}

export type CharacterImportance = 'background' | 'secondary' | 'key';

export type FamilyRelationType = 'parent' | 'spouse' | 'child' | 'sibling';

export interface FamilyRelation {
  id: string;
  targetId: string;
  relationType: FamilyRelationType;
  note?: string;
  autoGenerated?: boolean;
}

export type RomanceStage =
  | 'none'
  | 'curious'
  | 'flirting'
  | 'affectionate'
  | 'intimate_ready';

export interface NpcRomanceState {
  attraction: number; // 0..100
  affection: number; // 0..100 (linked with positive relation tags & trust)
  trust: number; // -100..+100 (synced with relation to hero unless locked)
  autonomousCrush: boolean; // may develop crush spontaneously or from player actions
  initiativeLevel: number; // 0..100 boldness to make the first move
  stage: RomanceStage;
  locked?: boolean; // prevents AI auto-updates to romanceState
  disabled?: boolean; // forbids romance & initiative for this NPC
  lastInitiativeTurn?: number;
  lastInitiativeAction?: string;
  lastReason?: string;
}

export interface RomanceUpdate {
  npcId: string;
  attractionDelta?: number;
  newStage?: RomanceStage;
  initiativeAction?: string;
  reason?: string;
}

export interface CharacterRelation {
  id: string;
  targetId: string;
  facets: string[];
  note?: string;
  isSecret?: boolean;
  trust?: number; // -100..+100 asymmetric trust scale
  locked?: boolean; // when true, AI auto-updates skip this relation
}

export interface ScheduleSlot {
  id: string;
  days: number[]; // 0=пн .. 6=вс
  fromHour: number;
  toHour: number;
  activity: string;
  place: string;
}

export type NpcGoalStatus = 'active' | 'closed' | 'failed' | 'archived' | 'quiet';

export interface NpcGoal {
  id: string;
  title: string;
  reward: number; // 0..6
  status: NpcGoalStatus;
  note?: string;
}

export interface WoundSlots {
  scratch: number; // 0..3 (-5 per slot, max -15)
  wound: number;   // 0..2 (-10 per slot, max -20)
  severe: number;  // 0..1 (-30 per slot, max -30)
}

export interface WoundEntry {
  id: string;
  label: string;
  severity: Exclude<WoundStage, 'healthy'>;
  note?: string;
  source?: string;
  turnNumber?: number;
  dateLabel?: string;
  cascadedFrom?: Exclude<WoundStage, 'healthy'>;
  healed?: boolean;
}

export type WoundIgnoreLevel = 'none' | 'partial' | 'full';
export type WoundIgnoreScope = 'roll' | 'scene';

export interface StatusEffect {
  id: string;
  name: string;
  kind: 'buff' | 'debuff';
  duration: string;
  description: string;
  skillMod?: string;
  ignoreWoundPenalty?: WoundIgnoreLevel;
  ignoreWoundScope?: WoundIgnoreScope;
  instructions?: AgentInstruction[];
}

export interface PregnancyStatus {
  isPregnant: boolean;
  conceptionTurn?: number;
  conceptionDay?: number;
  dueDay?: number;
  partnerId?: string;
  partnerName?: string;
  note?: string;
}

export type MaritalStatus =
  | 'single'
  | 'in_relationship'
  | 'engaged'
  | 'married'
  | 'widowed'
  | 'divorced'
  | 'complicated';

export interface BodySensitivityZone {
  id: string;
  label: string;
  value: number; // 0..100
  note?: string;
  isCustom?: boolean;
}

export interface CharacterProfile {
  id: string;
  name: string;
  title: string;
  isPlayer: boolean;
  role?: 'player' | 'npc';
  inParty: boolean;
  inScene: boolean;
  portraitUrl: string;
  avatarUrl?: string;
  bio: string;
  personality: string;
  appearance: string;
  wound: WoundStage;
  worldParams: Record<string, string>;
  customWorldParams?: Record<string, CustomWorldParamEntry>;
  stats: Record<string, number>;
  skills: Record<string, number>;
  equipment: Partial<Record<EquipmentSlotKey, EquipmentItem>>;
  inventory: EquipmentItem[];
  resources: ResourceState[];
  techniques: WorldTechniqueDef[];
  effects: StatusEffect[];
  relationship?: string;
  notes?: string;
  locationId?: string;
  alive: boolean;
  importance?: CharacterImportance;
  gender?: string;
  birthDate?: string;
  birthYear?: number;
  birthMonthIndex?: number;
  birthDay?: number;
  age?: number;
  ageAtStart?: number;
  startYear?: number;
  species?: string;
  subspecies?: string;
  count?: number;
  speechStyle?: string;
  hiddenGoals?: string;
  appearanceTags?: string[];
  attractiveness?: number; // 0..100
  opennessStyle?: number; // 0..100
  physique?: string;
  physiqueBonus?: string;
  intimacyPreferences?: string;
  intimacyBoundaries?: string;
  pregnancy?: PregnancyStatus;
  maritalStatus?: MaritalStatus;
  libidoLevel?: number; // 0..100
  fetishes?: string[];
  bodySensitivity?: BodySensitivityZone[];
  isVirgin?: boolean;
  partnersCount?: number;
  sexualHistoryNote?: string;
  sexualHistorySecret?: boolean;
  bodyMeasurements?: BodyMeasurements;
  relations?: CharacterRelation[];
  family?: FamilyRelation[];
  schedule?: ScheduleSlot[];
  goals?: NpcGoal[];
  wounds?: WoundEntry[];
  woundSlots?: WoundSlots;
  nearDeath?: boolean;
  manualOverrides?: Record<string, boolean>;
  originId?: string;
  combatStyleId?: string;
  weaknessId?: string;
  progressionXp?: Record<string, number>;
  attachments?: MediaAttachment[];
  romanceState?: NpcRomanceState;
  codexId?: string;
  npcMilestones?: NpcMilestone[];
  appliedMilestoneIds?: string[];
  chronology?: CharacterChronologyEntry[];
}

export interface BodyMeasurementZone {
  id: string;
  label: string;
  value: string;
  note?: string;
  isCustom?: boolean;
  isSecret?: boolean;
}

export interface BodyMeasurements {
  chest?: string;
  glutesHips?: string;
  intimate?: string;
  intimateNote?: string;
  isSecret?: boolean;
  zones?: BodyMeasurementZone[];
}

export type ActionMode = 'action' | 'private' | 'ooc';

export interface DiceRollRecord {
  id: string;
  formula: string;
  rolls: number[];
  modifier: number;
  total: number;
  label?: string;
  timestamp: string;
  kind?: 'dice' | 'check';
  baseRoll?: number;
  statName?: string;
  statValue?: number;
  skillName?: string;
  skillValue?: number;
  difficulty?: number;
  chancePct?: number;
  margin?: number;
  success?: boolean;
  woundPenaltyRaw?: number;
  woundPenaltyApplied?: number;
  woundPenaltyIgnored?: WoundIgnoreLevel;
  woundPenaltySource?: string;
  target?: number;
  reason?: string;
}

export type TurnPipelineStageId =
  | 'queued'
  | 'scene'
  | 'judge'
  | 'memory'
  | 'writing'
  | 'consequences';

export type TurnStageStatus = 'pending' | 'active' | 'done' | 'skipped' | 'cancelled';

export interface TurnStageUpdate {
  stage: TurnPipelineStageId;
  status: TurnStageStatus;
  subtitle?: string;
  roll?: DiceRollRecord;
}

export interface PipelineStepTrace {
  id: string;
  phase: 'pre' | 'gen' | 'post' | 'session';
  label: string;
  detail: string;
  durationMs: number;
  status: 'done' | 'skipped' | 'warn';
}

export interface TurnSnapshot {
  wound: WoundStage;
  resources: ResourceState[];
  effects: StatusEffect[];
  locationId: string;
  calendarDay: number;
  calendarHour: number;
  quests: QuestRecord[];
  alive?: boolean;
  heroId?: string;
  memories?: MemoryCard[];
  offscreenEvents?: OffscreenEvent[];
  deathCount?: number;
}

export interface TurnEntry {
  id: string;
  turnNumber: number;
  mode: ActionMode | 'narrator' | 'system';
  author: string;
  text: string;
  timestamp: string;
  sessionNumber: number;
  diceRoll?: DiceRollRecord;
  suggestions?: string[];
  rawResponse?: string;
  parseWarning?: string;
  appliedDeltas?: string[];
  mercyTriggered?: boolean;
  heroDied?: boolean;
  pipelineTrace?: PipelineStepTrace[];
  snapshotBefore?: TurnSnapshot;
  isPrivate?: boolean;
  appearedCharacters?: { id: string; name: string; tag: string }[];
  inventoryChanges?: { name: string; action: 'added' | 'consumed'; quantity?: number }[];
  aoeResults?: AoeTargetResult[];
  abortedActions?: string[];
  attachments?: MediaAttachment[];
  romanceUpdates?: RomanceUpdate[];
}

export interface AoeTargetResult {
  targetId: string;
  targetName: string;
  damageType?: string;
  baseStage: WoundStage;
  finalStage: WoundStage;
  modifierNote?: string;
  abortedDeath?: boolean;
}

export interface CharacterTemplate {
  id: string;
  name: string;
  title: string;
  species?: string;
  bio?: string;
  personality?: string;
  stats?: Record<string, number>;
  skills?: Record<string, number>;
}

export interface RomancePreferences {
  level: RomanceLevel;
  boundaries?: string;
  tropes?: string[];
}

export type CompressionLevel = 'none' | 'gentle' | 'dense' | 'hard';

export interface MemoryCard {
  id: string;
  title: string;
  content: string;
  compression: CompressionLevel;
  importance: 1 | 2 | 3 | 4 | 5;
  turnRange: string;
  tags: string[];
  pinned: boolean;
  updatedAt: string;
}

export interface FactionState {
  id: string;
  name: string;
  summary: string;
  attitude: number; // -100..100
  influence: number; // 0..100
  goal: string;
  status: string;
  locationId?: string;
  internalRift?: string;
  outsiderStance?: string;
  playerReputation?: number; // -100..100 independent of individual NPC trust
}

export type RecurrenceType = 'once' | 'weekly' | 'monthly' | 'yearly' | 'custom';
export type CalendarEventRecurrence = RecurrenceType | 'none' | 'daily';
export type CalendarEventSource = 'world' | 'manual' | 'ai';

export interface CalendarDate {
  day: number;
  monthIndex: number;
  year: number;
  hour: number;
  minute: number;
}

export type CalendarOutcomeTarget = 'player' | 'party' | { npcId: string };
export type CalendarOutcomeKind =
  | 'stat'
  | 'title'
  | 'ability'
  | 'item'
  | 'effect'
  | 'reputation'
  | 'custom';
export type CalendarOutcomeOperation = 'add' | 'set' | 'remove';

export interface CalendarOutcome {
  id: string;
  target: CalendarOutcomeTarget;
  kind: CalendarOutcomeKind;
  key: string;
  operation: CalendarOutcomeOperation;
  value: number | string | Record<string, unknown>;
  conditionLabel?: string;
  applied: boolean;
  appliedAtDate?: string;
  appliedTurn?: number;
}

export interface CharacterProgressUpdate {
  target?: CalendarOutcomeTarget;
  targetName?: string;
  kind: CalendarOutcomeKind;
  key: string;
  operation: CalendarOutcomeOperation;
  value: number | string | Record<string, unknown>;
  reason?: string;
}

export interface TurnResponse {
  narrative: string;
  suggestions: string[];
  wound?: WoundStage;
  fatal?: boolean;
  resourceDelta?: Record<string, number>;
  newMemory?: { title: string; content: string };
  addEffect?: { name: string; kind: 'buff' | 'debuff'; duration: string; description: string };
  locationHint?: string;
  offscreenNote?: string;
  gmOperations?: unknown;
  damageType?: string;
  aoeAttack?: { targetNames: string[]; baseStage: WoundStage; damageType?: string };
  pendingCounterActions?: { actorName: string; action: string }[];
  combatEnded?: boolean;
  diceRoll?: SmartDiceRoll | null;
  romanceUpdates?: RomanceUpdate[];
  abilityUpdates?: AbilityUpdate[];
  appliedCalendarOutcomes?: string[];
  characterProgressUpdates?: CharacterProgressUpdate[];
  appliedFields: string[];
  ignoredFields: string[];
  parseError?: string;
}

export interface WorldCalendarEvent {
  id: string;
  day: number;
  monthIndex: number;
  year: number;
  hour?: number;
  minute?: number;
  title: string;
  description: string;
  reminder?: string;
  adaptRule?: string;
  conditions?: string;
  factionName?: string;
  status: 'scheduled' | 'done' | 'archived';
  recurrence?: CalendarEventRecurrence;
  customPeriodDays?: number;
  checkCondition?: string;
  heroParticipates?: boolean;
  playerInvolved?: boolean;
  source?: CalendarEventSource;
  canonWeight?: number;
  arc?: string;
  spoilerArc?: string;
  participants?: string[];
  archiveReason?: string;
  triggeredTurn?: number;
  outcomes?: CalendarOutcome[];
  outcomeLog?: string[];
}

export type CalendarEvent = WorldCalendarEvent;

export interface OffscreenEvent {
  id: string;
  turnNumber: number;
  factionName: string;
  summary: string;
  impact: string;
  source?: EvolutionSource;
  characterId?: string;
  chronologyEntryId?: string;
  milestoneId?: string;
  reverted?: boolean;
}

export type RumorReliability = 'low' | 'medium' | 'high' | 'confirmed';

export interface RumorRecord {
  id: string;
  title: string;
  content: string;
  zoneOrFaction: string;
  locationId?: string;
  knownLocationIds?: string[];
  witnesses?: string[];
  reliability: RumorReliability;
  isHidden: boolean;
  sourceTurn?: number;
  updatedAt: string;
}

export interface LocationRoom {
  id: string;
  name: string;
  description: string;
}

export interface LocationStorage {
  id: string;
  name: string;
  description: string;
  contents: string;
  upkeepResource?: string;
  upkeepCost?: number;
}

export interface WorldLocation {
  id: string;
  name: string;
  region: string;
  description: string;
  atmosphere: string;
  x: number; // 0..100
  y: number; // 0..100
  discovered: boolean;
  connections: string[];
  ownerId?: string;
  rooms?: LocationRoom[];
  storages?: LocationStorage[];
  anomaly?: string;
  dangerLevel?: 'safe' | 'caution' | 'dangerous' | 'deadly';
  rumorHint?: string;
}

export interface LoreEntry {
  id: string;
  title: string;
  category: string;
  content: string;
  known: boolean;
}

export interface AdultContentSettings {
  enabled: boolean;
  frequency: number; // 0..100
}

export interface LoveAtFirstSightSettings {
  enabled: boolean;
  chance: number; // 0..100
  oppositeGenderOnly: boolean;
  cooldownTurns: number;
  maxTriggers: number; // 0 = unlimited
  triggeredCount: number;
  lastTriggeredTurn: number;
}

export type PregnancyFrequency = 'low' | 'medium' | 'high';
export type HardChoiceFrequency = 'low' | 'medium' | 'high';

export interface WorldRealismSettings {
  worldBeautyDensity: number; // 0..100
  worldProvocativeness: number; // 0..100
  worldCrueltyAndThreats: number; // 0..100
  worldIntimacyRealism: boolean;
  pregnancyEnabled: boolean;
  pregnancyFrequency: PregnancyFrequency;
  unhealthyLoveEnabled: boolean;
  unhealthyLoveChance: number; // 0..100
  fetishesEnabled: boolean;
  fetishCatalog: string[];
  libidoEnabled: boolean;
  hardChoicesEnabled: boolean;
  hardChoicesFrequency: HardChoiceFrequency;
  hardChoicesCooldownTurns: number;
  lastHardChoiceTurn: number;
  allowPhysiqueStatBonus?: boolean;
  threatCooldownTurns: number;
  intimacyCooldownTurns: number;
  lastThreatTurn: number;
  lastIntimacyTurn: number;
}

export type GameDifficulty = 'no_rules' | 'easy' | 'medium' | 'hard' | 'nightmare';

export interface CampaignModules {
  difficulty?: GameDifficulty;
  ironMan?: boolean;
  ironManLockedOut?: boolean; // Once disabled after campaign start, permanently off
  lifestyleEnabled?: boolean; // Быт (ежедневное списание денег и еды)
  familyTreeEnabled?: boolean; // Семейное древо (UI только у NPC)
  relayEnabled: boolean; // Эстафета (продолжение после гибели)
  mercyEnabled: boolean; // Пощада (шанс пощады)
  mercyChance: number;
  mercyUsedCount?: number;
  gachaSetupPending?: boolean;
  compressionLevel: CompressionLevel;
  worldRuleToggles: {
    antiMetagame: boolean;
    gachaSystem: boolean;
    hardcoreWounds: boolean;
    slowTravel: boolean;
    scarceResources: boolean;
    dynamicFactions: boolean;
    dynamicReputation?: boolean;
  };
  customPromptNote: string;
  adultContent?: AdultContentSettings;
  loveAtFirstSight?: LoveAtFirstSightSettings;
  worldRevolvesAroundYou?: boolean;
  realismSettings?: WorldRealismSettings;
}

export interface CampaignSave {
  id: string;
  label: string;
  turnNumber: number;
  timestamp: string;
  locationName: string;
  summary: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  caption: string;
  url: string;
  turnNumber: number;
  kind: 'scene' | 'portrait' | 'artifact';
}

export interface GmChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  includedTurns?: boolean;
  rawResponse?: string;
}

export interface CalendarState {
  year: number;
  monthIndex: number;
  day: number;
  hour: number;
  minute?: number;
  weather: string;
  seasonNote: string;
}

export interface SessionMeta {
  number: number;
  title: string;
  summary: string;
  startedAt: string;
  turnFrom: number;
  turnTo: number;
}

export type GmControlMode = 'auto' | 'confirm_critical' | 'suggest_only';

export type PactPartyType = 'self' | 'familiar' | 'npc' | 'entity';
export type PactStatus =
  | 'draft'
  | 'evaluating'
  | 'counteroffer'
  | 'active'
  | 'fulfilled'
  | 'violated'
  | 'rejected';

export type PactPenaltySeverity = 'death' | 'critical_maim' | 'worse_than_death' | 'ruin';
export type PactCostKind = 'item' | 'ability' | 'wound_limb' | 'resource' | 'restriction';
export type PactRewardKind = 'ability' | 'sub_ability' | 'upgrade' | 'item' | 'effect';

export interface PactTermCost {
  id: string;
  kind: PactCostKind;
  label: string;
  targetName?: string;
  amount?: number;
  woundSeverity?: Exclude<WoundStage, 'healthy'>;
}

export interface PactTermReward {
  id: string;
  kind: PactRewardKind;
  label: string;
  description?: string;
  category?: string;
  modifier?: string;
  isAoe?: boolean;
  instantEffect?: boolean;
  targetAbilityName?: string;
}

export interface PactVerdict {
  timestamp: string;
  decision: 'accepted' | 'counteroffer' | 'rejected';
  score: number;
  reasoning: string;
  costSummary: string;
  rewardSummary: string;
  counterOfferNote?: string;
  usedLiveModel: boolean;
}

export interface PactCounterOffer {
  note: string;
  suggestedExtraCost?: string;
  suggestedReducedReward?: string;
}

export interface PactViolationRecord {
  id: string;
  pactId: string;
  pactTitle: string;
  turnNumber: number;
  timestamp: string;
  reason: string;
  severity: PactPenaltySeverity;
  wasHidden: boolean;
  appliedSummary: string;
}

export interface PactRecord {
  id: string;
  title: string;
  partyType: PactPartyType;
  partyName: string;
  partyCharacterId?: string;
  costs: PactTermCost[];
  rewards: PactTermReward[];
  conditions: string;
  penaltyHidden: boolean;
  penaltySeverity: PactPenaltySeverity;
  penaltyDescription: string;
  status: PactStatus;
  createdAt: string;
  updatedAt: string;
  activatedAtTurn?: number;
  verdict?: PactVerdict;
  counterOffer?: PactCounterOffer;
  violationKeywords?: string[];
}

export type GmOperationType =
  | 'character.upsert'
  | 'character.archive'
  | 'character.ability'
  | 'character.effect'
  | 'character.inventory'
  | 'character.resource'
  | 'quest.upsert'
  | 'quest.archive'
  | 'faction.upsert'
  | 'calendar.update'
  | 'calendar.event'
  | 'memory.upsert'
  | 'memory.delete'
  | 'lore.upsert'
  | 'map.move'
  | 'map.location'
  | 'scene.update'
  | 'module.update'
  | 'template.upsert'
  | 'abilityCatalog.upsert'
  | 'effectCatalog.upsert'
  | 'offscreen.upsert'
  | 'pact.upsert'
  | 'romance.update'
  | 'rumor.upsert'
  | 'rumor.delete'
  | 'dilemma.upsert'
  | 'dilemma.delete';

export type MoralDilemmaDirectionType = 'self_sacrifice' | 'shift_cost' | 'refuse' | 'risk_bypass';

export interface MoralDilemmaConsequence {
  id: string;
  label: string;
  category: 'freedom' | 'status' | 'resource' | 'relation' | 'safety' | 'reputation' | 'other';
  detail: string;
  active: boolean;
  rolledBack?: boolean;
}

export interface MoralDilemmaRecord {
  id: string;
  title: string;
  promptSummary: string;
  chosenDirection?: MoralDilemmaDirectionType;
  chosenDirectionLabel?: string;
  status: 'open' | 'resolved' | 'rolled_back';
  turnNumber: number;
  consequences: MoralDilemmaConsequence[];
  isHidden?: boolean;
  updatedAt: string;
}

export interface ManualOverrideConflict {
  id: string;
  timestamp: string;
  source: 'turn' | 'gm-chat';
  turnNumber: number;
  entityType: 'character' | 'campaign' | 'rumor' | 'dilemma';
  entityId: string;
  entityLabel: string;
  fieldKey: string;
  fieldLabel: string;
  currentValueSummary: string;
  proposedValueSummary: string;
  proposedOperation: GmOperation;
}

export interface GmOperation {
  id: string;
  type: GmOperationType;
  target: string;
  summary: string;
  critical: boolean;
  payload: Record<string, unknown>;
}

export interface RejectedGmOperation {
  id: string;
  rawType: string;
  reason: string;
  rawJson: string;
}

export interface GmAuditEntry {
  id: string;
  timestamp: string;
  source: 'turn' | 'gm-chat';
  turnNumber: number;
  type: GmOperationType | 'blocked';
  target: string;
  summary: string;
  before: string;
  after: string;
  status: 'applied' | 'pending' | 'rejected' | 'rolled_back';
  path?: string;
  agent?: string;
  reason?: string;
  snapshotJson?: string;
}

export interface GmPendingBatch {
  id: string;
  timestamp: string;
  source: 'turn' | 'gm-chat';
  turnNumber: number;
  reason: string;
  operations: GmOperation[];
}

export interface GmMutationSnapshot {
  id: string;
  timestamp: string;
  turnNumber: number;
  source: 'turn' | 'gm-chat';
  summary: string;
  stateJson: string;
}

export interface GmLastPacketReport {
  timestamp: string;
  source: 'turn' | 'gm-chat';
  rawPacket: string;
  acceptedCount: number;
  pendingCount: number;
  rejected: RejectedGmOperation[];
}

export interface Campaign {
  id: string;
  worldId: string;
  title: string;
  subtitle: string;
  backdropUrl: string;
  createdAt: string;
  updatedAt: string;
  currentSession: number;
  currentLocationId: string;
  calendar: CalendarState;
  sceneAtmosphere: string;
  turnCount: number;
  sessions: SessionMeta[];
  characters: CharacterProfile[];
  quests: QuestRecord[];
  turns: TurnEntry[];
  memories: MemoryCard[];
  factions: FactionState[];
  rumors?: RumorRecord[];
  dilemmas?: MoralDilemmaRecord[];
  manualOverrides?: Record<string, boolean>;
  manualOverrideConflicts?: ManualOverrideConflict[];
  offscreenEvents: OffscreenEvent[];
  locations: WorldLocation[];
  lore: LoreEntry[];
  saves: CampaignSave[];
  gallery: GalleryItem[];
  gmChat: GmChatMessage[];
  modules: CampaignModules;
  lastStitchSummary?: string;
  calendarEvents?: WorldCalendarEvent[];
  gmControlMode?: GmControlMode;
  gmAuditLog?: GmAuditEntry[];
  gmPendingBatches?: GmPendingBatch[];
  gmLastSnapshot?: GmMutationSnapshot;
  lastGmPacket?: GmLastPacketReport;
  characterTemplates?: CharacterTemplate[];
  abilityCatalog?: WorldTechniqueDef[];
  effectCatalog?: StatusEffect[];
  romancePreferences?: RomancePreferences;
  pacts?: PactRecord[];
  pactViolations?: PactViolationRecord[];
  divergence?: number;
  activeBookmarkId?: string;
  freeTimelineMode?: boolean;
  timelineEvents?: TimelineEvent[];
  discoveredCodexIds?: string[];
  playTimeMinutes: number;
  deathCount: number;
}

export interface AppState {
  schemaVersion: number;
  apiSettings: ApiSettings;
  readingSettings: ReadingSettings;
  worlds: WorldSchema[];
  campaigns: Campaign[];
  activeCampaignId: string | null;
}

export interface EquipmentSlotMeta {
  key: EquipmentSlotKey;
  label: string;
}

export const EQUIPMENT_SLOTS: EquipmentSlotMeta[] = [
  { key: 'head', label: 'Голова' },
  { key: 'trinkets', label: 'Мелочи' },
  { key: 'outer', label: 'Верхний слой' },
  { key: 'torso', label: 'Торс' },
  { key: 'hands', label: 'Кисти' },
  { key: 'under', label: 'Бельё' },
  { key: 'legs', label: 'Ноги' },
  { key: 'feet', label: 'Обувь' },
  { key: 'held', label: 'В руках' },
];
