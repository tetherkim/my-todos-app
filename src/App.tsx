import { useState, useEffect, useMemo, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import dayjs from "dayjs";
import isBetween from "dayjs/plugin/isBetween";
import weekday from "dayjs/plugin/weekday";
import localeData from "dayjs/plugin/localeData";
import "dayjs/locale/ko";
import "./App.css";

// dayjs 설정
dayjs.extend(isBetween);
dayjs.extend(weekday);
dayjs.extend(localeData);
dayjs.locale("ko");

interface Todo {
  id: number;
  task: string;
  completed: boolean;
  created_date: string;
  is_focus: boolean;
  total_time: number;
  timer_start: number | null;
  estimated_time: number;
}

interface Marking {
  id: number;
  start_date: string;
  end_date: string;
  label: string;
  category: string;
  batch_id: string;
}

interface MarkingProgress {
  batch_id: string;
  label: string;
  category: string;
  total_tasks: number;
  completed_tasks: number;
  percentage: number;
  total_duration: number;
}

interface MonthlyStats {
  category: string;
  month: string;
  total_tasks: number;
  completed_tasks: number;
  percentage: number;
}

const CATEGORIES = [
  { label: "업무 스킬 배우기", color: "green", description: "현업에 즉시 적용 가능한 프레임워크(Spring, React 등) 숙련도 향상" },
  { label: "업무 효율 기르기", color: "blue", description: "작업 속도와 품질을 높이는 도구(Git, CI/CD, 자동화) 및 프로세스 개선" },
  { label: "전문성 키우기", color: "red", description: "시스템의 근본 원리를 이해하는 CS 지식(자료구조, OS, 네트워크) 딥다이브" },
];

function App() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [markings, setMarkings] = useState<Marking[]>([]);
  const [streakDates, setStreakDates] = useState<string[]>([]);
  const [markingProgress, setMarkingProgress] = useState<MarkingProgress[]>([]);
  const [monthlyStats, setMonthlyStats] = useState<MonthlyStats[]>([]);
  const [newTask, setNewTask] = useState("");
  const [estimatedMins, setEstimatedMins] = useState("");
  const [currentMonth, setCurrentMonth] = useState(dayjs().startOf("month"));
  const [selectedDate, setSelectedDate] = useState(dayjs().format("YYYY-MM-DD"));
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window !== "undefined") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  });

  const [now, setNow] = useState(Math.floor(Date.now() / 1000));

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<string | null>(null);
  const [dragCurrent, setDragCurrent] = useState<string | null>(null);
  const [dragMode, setDragMode] = useState<'none' | 'range' | 'weekday'>('none');
  const [selection, setSelection] = useState<string[]>([]);
  const [popupPos, setPopupPos] = useState<{ x: number; y: number } | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const mouseCoords = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    if (isDarkMode) document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
  }, [isDarkMode]);

  const fetchData = async () => {
    try {
      const monthStr = currentMonth.format("YYYY-MM");
      const lastMonthStr = currentMonth.subtract(1, "month").format("YYYY-MM");
      
      const [todosResult, markingsResult, streakResult, progressResult, monthlyResult] = await Promise.all([
        invoke<Todo[]>("get_todos", { dateFilter: selectedDate }),
        invoke<Marking[]>("get_markings"),
        invoke<string[]>("get_streak_dates"),
        invoke<MarkingProgress[]>("get_marking_progress", { monthFilter: monthStr }),
        invoke<MonthlyStats[]>("get_monthly_comparison", { currentMonth: monthStr, lastMonth: lastMonthStr })
      ]);
      setTodos(todosResult);
      setMarkings(markingsResult);
      setStreakDates(streakResult);
      setMarkingProgress(progressResult);
      setMonthlyStats(monthlyResult);
    } catch (error) {
      console.error("데이터 로드 실패:", error);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedDate, currentMonth]);

  const currentStreak = useMemo(() => {
    let count = 0;
    let checkDate = dayjs();
    if (!streakDates.includes(checkDate.format("YYYY-MM-DD"))) checkDate = checkDate.subtract(1, "day");
    while (streakDates.includes(checkDate.format("YYYY-MM-DD"))) {
      count++;
      checkDate = checkDate.subtract(1, "day");
    }
    return count;
  }, [streakDates]);

  const days = useMemo(() => {
    const startOfMonth = currentMonth.startOf("month");
    const endOfMonth = currentMonth.endOf("month");
    const startDate = startOfMonth.startOf("week");
    const endDate = endOfMonth.endOf("week");
    const calendarDays = [];
    let day = startDate;
    while (day.isBefore(endDate) || day.isSame(endDate, "day")) {
      calendarDays.push(day);
      day = day.add(1, "day");
    }
    return calendarDays;
  }, [currentMonth]);

  const onMouseDown = (e: React.MouseEvent, dateStr: string) => {
    setIsDragging(true);
    setDragStart(dateStr);
    setDragCurrent(dateStr);
    setDragMode('none');
    setSelection([]);
    setPopupPos(null);
    mouseCoords.current = { x: e.clientX, y: e.clientY };
    const hasMarking = markings.find(m => dayjs(dateStr).isBetween(m.start_date, m.end_date, 'day', '[]'));
    if (hasMarking) {
      longPressTimer.current = window.setTimeout(() => {
        setSelection([dateStr]);
        setPopupPos({ x: mouseCoords.current.x, y: mouseCoords.current.y });
        setIsDragging(false);
      }, 600);
    }
  };

  const onMouseEnter = (dateStr: string) => {
    if (isDragging) {
      setDragCurrent(dateStr);
      if (dragMode === 'none' && dragStart !== dateStr) {
        const start = dayjs(dragStart);
        const current = dayjs(dateStr);
        if (start.weekday() === current.weekday()) setDragMode('weekday');
        else setDragMode('range');
      }
      if (dragStart !== dateStr && longPressTimer.current) {
        clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
      }
    }
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    if (!isDragging || !dragStart || !dragCurrent) return;
    setIsDragging(false);
    const start = dayjs(dragStart);
    const end = dayjs(dragCurrent);
    let selected: string[] = [];
    if (dragMode === 'weekday') {
      const targetWeekday = start.weekday();
      const minDate = start.isBefore(end) ? start : end;
      const maxDate = start.isBefore(end) ? end : start;
      let temp = minDate;
      while (temp.isBefore(maxDate) || temp.isSame(maxDate, 'day')) {
        if (temp.weekday() === targetWeekday) selected.push(temp.format("YYYY-MM-DD"));
        temp = temp.add(1, 'day');
      }
    } else {
      const minDate = start.isBefore(end) ? start : end;
      const maxDate = start.isBefore(end) ? end : start;
      let temp = minDate;
      while (temp.isBefore(maxDate) || temp.isSame(maxDate, 'day')) {
        selected.push(temp.format("YYYY-MM-DD"));
        temp = temp.add(1, 'day');
      }
    }
    setSelection(selected);
    if (selected.length > 1) setPopupPos({ x: e.clientX, y: e.clientY });
  };

  const selectAllWeekday = (weekdayIndex: number) => {
    const selected: string[] = [];
    days.forEach(day => {
      if (day.weekday() === weekdayIndex && day.isSame(currentMonth, 'month')) selected.push(day.format("YYYY-MM-DD"));
    });
    setSelection(selected);
    setPopupPos({ x: window.innerWidth / 2 - 80, y: window.innerHeight / 2 - 100 });
  };

  const onDoubleClick = (e: React.MouseEvent, dateStr: string) => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    setSelection([dateStr]);
    setPopupPos({ x: e.clientX, y: e.clientY });
  };

  const applyMarking = async (category: string, label: string) => {
    if (selection.length === 0) return;
    try {
      const overlappingMarkings = markings.filter(m => selection.some(date => dayjs(date).isBetween(m.start_date, m.end_date, 'day', '[]')));
      if (overlappingMarkings.length > 0) {
        const batchIds = Array.from(new Set(overlappingMarkings.map(m => m.batch_id)));
        for (const bId of batchIds) {
          const batchItems = markings.filter(m => m.batch_id === bId);
          if (batchItems.length === 0) continue;
          const originalLabel = batchItems[0].label;
          const originalCategory = batchItems[0].category;
          let batchDates: string[] = [];
          batchItems.forEach(item => {
            let curr = dayjs(item.start_date);
            const end = dayjs(item.end_date);
            while(curr.isBefore(end) || curr.isSame(end, 'day')) {
              batchDates.push(curr.format("YYYY-MM-DD"));
              curr = curr.add(1, 'day');
            }
          });
          const remainingDates = batchDates.filter(d => !selection.includes(d));
          await invoke("delete_marking", { id: batchItems[0].id });
          if (remainingDates.length > 0) {
            const sortedRemaining = [...remainingDates].sort();
            const newBatchId = crypto.randomUUID();
            let ranges: {start: string, end: string}[] = [];
            let rStart = sortedRemaining[0];
            let last = rStart;
            for (let i = 1; i < sortedRemaining.length; i++) {
              if (dayjs(sortedRemaining[i]).diff(dayjs(last), 'day') === 1) last = sortedRemaining[i];
              else { ranges.push({ start: rStart, end: last }); rStart = sortedRemaining[i]; last = rStart; }
            }
            ranges.push({ start: rStart, end: last });
            await Promise.all(ranges.map(r => invoke("add_marking", { startDate: r.start, endDate: r.end, label: originalLabel, category: originalCategory, batchId: newBatchId })));
          }
        }
      }
      const newBatchId = crypto.randomUUID();
      const sortedSelection = [...selection].sort();
      const isContiguous = sortedSelection.every((d, i) => i === 0 || dayjs(d).diff(dayjs(sortedSelection[i-1]), 'day') === 1);
      if (isContiguous) {
        await invoke("add_marking", { startDate: sortedSelection[0], endDate: sortedSelection[sortedSelection.length - 1], label, category, batchId: newBatchId });
      } else {
        await Promise.all(sortedSelection.map(d => invoke("add_marking", { startDate: d, endDate: d, label, category, batchId: newBatchId })));
      }
      setSelection([]);
      setPopupPos(null);
      fetchData();
    } catch (error) {
      console.error("마킹 저장 실패:", error);
    }
  };

  const deleteMarking = async (id: number) => {
    try {
      await invoke("delete_marking", { id });
      setSelection([]);
      setPopupPos(null);
      fetchData();
    } catch (error) {
      console.error("마킹 삭제 실패:", error);
    }
  };

  const addTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTask.trim()) return;
    try {
      const hasMarking = markings.some(m => dayjs(selectedDate).isBetween(m.start_date, m.end_date, 'day', '[]'));
      const estimatedSeconds = estimatedMins ? parseInt(estimatedMins) * 60 : 0;
      await invoke("add_todo", { task: newTask, createdDate: selectedDate, isFocus: hasMarking, estimatedTime: estimatedSeconds });
      setNewTask("");
      setEstimatedMins("");
      fetchData();
    } catch (error) {
      console.error("할 일 추가 실패:", error);
    }
  };

  const toggleFocus = async (id: number, currentFocus: boolean) => {
    try {
      await invoke("toggle_todo_focus", { id, isFocus: !currentFocus });
      fetchData();
    } catch (error) {
      console.error("집중 상태 변경 실패:", error);
    }
  };

  const startTimer = async (id: number) => {
    try {
      await invoke("start_timer", { id });
      fetchData();
    } catch (error) {
      console.error("타이머 시작 실패:", error);
    }
  };

  const stopTimer = async (id: number) => {
    try {
      await invoke("stop_timer", { id });
      fetchData();
    } catch (error) {
      console.error("타이머 중지 실패:", error);
    }
  };

  const formatTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const currentMarking = useMemo(() => {
    return markings.find(m => dayjs(selectedDate).isBetween(m.start_date, m.end_date, 'day', '[]'));
  }, [selectedDate, markings]);

  const currentProgress = useMemo(() => {
    if (!currentMarking) return null;
    return markingProgress.find(p => p.batch_id === currentMarking.batch_id);
  }, [currentMarking, markingProgress]);

  const existingMarkingForPopup = useMemo(() => {
    if (selection.length === 1) {
      const date = selection[0];
      return markings.find(m => dayjs(date).isBetween(m.start_date, m.end_date, 'day', '[]'));
    }
    return null;
  }, [selection, markings]);

  const growthReports = useMemo(() => {
    const currentMonthStr = currentMonth.format("YYYY-MM");
    const lastMonthStr = currentMonth.subtract(1, "month").format("YYYY-MM");
    const categories = Array.from(new Set(monthlyStats.map(s => s.category)));
    return categories.map(cat => {
      const current = monthlyStats.find(s => s.category === cat && s.month === currentMonthStr);
      const last = monthlyStats.find(s => s.category === cat && s.month === lastMonthStr);
      const currentPerc = current?.percentage || 0;
      const lastPerc = last?.percentage || 0;
      const diff = currentPerc - lastPerc;
      return { category: cat, diff, current: currentPerc, last: lastPerc };
    }).filter(r => r.current > 0 || r.last > 0);
  }, [monthlyStats, currentMonth]);

  const totalDayTime = useMemo(() => {
    return todos.reduce((acc, todo) => {
      const liveTime = todo.timer_start ? now - todo.timer_start : 0;
      return acc + todo.total_time + liveTime;
    }, 0);
  }, [todos, now]);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#0f172a] py-4 md:py-8 px-4 font-sans select-none transition-colors duration-300" onMouseUp={onMouseUp}>
      <div className="max-w-5xl mx-auto flex flex-col lg:flex-row items-start gap-6">
        
        {/* 달력 섹션 */}
        <div className="bg-white dark:bg-[#1e293b] rounded-3xl shadow-sm dark:shadow-2xl p-5 relative w-full lg:w-[340px] shrink-0 border border-gray-100 dark:border-slate-800 overflow-visible transition-all">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-black text-gray-800 dark:text-slate-100">{currentMonth.format("YYYY년 M월")}</h2>
              <button onClick={() => setIsDarkMode(!isDarkMode)} className="p-1.5 rounded-xl bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-yellow-400 hover:scale-110 transition-all">
                {isDarkMode ? (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 3v1m0 18v1m9-9h1M3 12h1m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707m12.728 12.728L5.121 5.121" /></svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>
                )}
              </button>
            </div>
            <div className="flex gap-1">
              <button onClick={() => setCurrentMonth(currentMonth.subtract(1, "month"))} className="p-1.5 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full transition-colors text-gray-400">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M15 19l-7-7 7-7" /></svg>
              </button>
              <button onClick={() => setCurrentMonth(currentMonth.add(1, "month"))} className="p-1.5 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full transition-colors text-gray-400">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
          </div>

          <div className="calendar-grid dark:bg-slate-800 dark:border-slate-800 mb-5">
            {["일", "월", "화", "수", "목", "금", "토"].map((d, i) => (
              <div key={d} className="calendar-header-cell dark:bg-slate-800/50 dark:text-slate-500" onClick={() => selectAllWeekday(i)}>{d}</div>
            ))}
            {days.map((day) => {
              const dateStr = day.format("YYYY-MM-DD");
              const isCurrentMonth = day.isSame(currentMonth, "month");
              const isToday = day.isSame(dayjs(), "day");
              const isSelected = selectedDate === dateStr;
              const isSelecting = selection.includes(dateStr) || (isDragging && dragStart && dragCurrent && (
                dragMode === 'weekday' 
                  ? (day.weekday() === dayjs(dragStart).weekday() && (dayjs(dateStr).isBetween(dragStart, dragCurrent, 'day', '[]') || dayjs(dateStr).isBetween(dragCurrent, dragStart, 'day', '[]')))
                  : (dayjs(dateStr).isBetween(dragStart, dragCurrent, 'day', '[]') || dayjs(dateStr).isBetween(dragCurrent, dragStart, 'day', '[]'))
              ));
              const marking = markings.find(m => dayjs(dateStr).isBetween(m.start_date, m.end_date, 'day', '[]'));
              const isStreak = streakDates.includes(dateStr);
              return (
                <div
                  key={dateStr}
                  className={`calendar-day-cell dark:bg-[#1e293b] ${!isCurrentMonth ? "not-current-month dark:text-slate-700" : "dark:text-slate-300"} ${isToday ? "is-today dark:text-blue-400" : ""} ${isSelected ? "is-selected dark:bg-slate-700" : ""} ${isSelecting ? "is-selecting" : ""}`}
                  onMouseDown={(e) => onMouseDown(e, dateStr)}
                  onMouseEnter={() => onMouseEnter(dateStr)}
                  onDoubleClick={(e) => onDoubleClick(e, dateStr)}
                  onClick={() => !isDragging && setSelectedDate(dateStr)}
                >
                  {marking && <div className={`marking-layer marking-${marking.category} dark:opacity-40`} />}
                  <span className="day-number">{day.date()}</span>
                  {isStreak && <div className="absolute bottom-1 right-1 text-[8px] animate-pulse">🔥</div>}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between mt-5 pt-4 border-t border-gray-50 dark:border-slate-800">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {CATEGORIES.map(cat => (
                <div key={cat.color} className="flex items-center gap-1.5">
                  <div className={`w-2.5 h-2.5 rounded-full marking-${cat.color} dark:opacity-60 border border-black/5 dark:border-white/10`} />
                  <span className="text-[10px] font-black text-gray-400 dark:text-slate-500 uppercase tracking-tighter">{cat.label}</span>
                </div>
              ))}
            </div>
            <div className="relative group cursor-help shrink-0">
              <span className="flex items-center justify-center w-3.5 h-3.5 rounded-full bg-gray-100 dark:bg-slate-800 text-[8px] font-black text-gray-400 dark:text-slate-400 transition-colors group-hover:bg-gray-200 dark:group-hover:bg-slate-700">?</span>
              <div className="absolute bottom-full right-0 mb-2 w-56 p-3 bg-gray-900 dark:bg-slate-700 text-white text-[10px] font-medium leading-relaxed rounded-xl shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50 pointer-events-none border border-white/5">
                <div className="space-y-2">
                  <div><span className="font-black text-green-400">업무 스킬:</span> Spring, React 등 실무 도구 숙련도 향상</div>
                  <div><span className="font-black text-blue-400">업무 효율:</span> Git, 자동화 등 프로세스 및 생산성 개선</div>
                  <div><span className="font-black text-red-400">전문성:</span> CS 지식(자료구조, OS 등) 시스템 근본 원리 파악</div>
                </div>
                <div className="absolute top-full right-1.5 border-4 border-transparent border-t-gray-900 dark:border-t-slate-700"></div>
              </div>
            </div>
          </div>

          {/* 대시보드 및 성장 리포트 */}
          <div className="space-y-4 pt-4 border-t border-gray-50 dark:border-slate-800">
            <div className="space-y-3">
              <h3 className="text-[10px] font-black text-gray-400 dark:text-slate-500 uppercase tracking-widest">이달의 목표 달성률 (집중 과제)</h3>
              {markingProgress.length === 0 && <p className="text-[10px] text-gray-300 dark:text-slate-600 font-bold py-2">지정된 목표가 없습니다.</p>}
              {markingProgress.map(p => (
                <div key={p.batch_id} className="space-y-1.5">
                  <div className="flex justify-between items-end text-[10px] font-bold">
                    <div className="flex flex-col">
                      <span className="text-gray-500 dark:text-slate-400">{p.label || "지정된 목표"}</span>
                      <span className="text-[9px] text-gray-400 font-mono">⏱️ {formatTime(p.total_duration)}</span>
                    </div>
                    <span className="text-gray-400 dark:text-slate-500">{Math.round(p.percentage)}%</span>
                  </div>
                  <div className="h-1 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className={`h-full transition-all duration-500 ${p.category === 'green' ? 'bg-green-500' : p.category === 'blue' ? 'bg-blue-500' : 'bg-red-500'}`} style={{ width: `${p.percentage}%` }} />
                  </div>
                </div>
              ))}
            </div>
            {growthReports.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[9px] font-black text-gray-400 dark:text-slate-500 uppercase tracking-widest">월간 성장 리포트</h3>
                <div className="grid gap-2">
                  {growthReports.map(r => (
                    <div key={r.category} className="bg-gray-50 dark:bg-slate-800/50 p-2.5 rounded-xl border border-gray-100 dark:border-slate-800/50 flex items-center justify-between">
                      <div className="flex flex-col min-w-0">
                        <span className="text-[9px] font-bold text-gray-400 truncate">{r.category}</span>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-[10px] font-bold text-gray-500">지난달 {Math.round(r.last)}%</span>
                          <span className="text-xs font-black text-gray-800 dark:text-slate-200">이번 달 {Math.round(r.current)}%</span>
                        </div>
                      </div>
                      <div className={`shrink-0 flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg font-black text-[9px] ${r.diff >= 0 ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}`}>
                        <span>{r.diff >= 0 ? '▲' : '▼'}</span>
                        <span>{Math.abs(Math.round(r.diff))}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {popupPos && (
            <div className="floating-popup dark:bg-slate-800 dark:border-slate-700" style={{ left: Math.min(popupPos.x, window.innerWidth - 180), top: popupPos.y }}>
              <p className="text-[8px] font-black text-gray-400 dark:text-slate-500 px-3 py-1 uppercase tracking-widest">{existingMarkingForPopup ? "관리" : "영역 지정"}</p>
              {!existingMarkingForPopup && CATEGORIES.map(cat => (
                <button key={cat.color} className={`popup-button btn-${cat.color} dark:hover:bg-slate-700/50`} onClick={() => applyMarking(cat.color, cat.label)}>{cat.label}</button>
              ))}
              {existingMarkingForPopup && <button className="popup-button text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 font-bold" onClick={() => deleteMarking(existingMarkingForPopup.id)}>전체 영역 삭제</button>}
              <button className="popup-button text-gray-400 dark:text-slate-500 hover:bg-gray-50 dark:hover:bg-slate-700/50 mt-1 border-t border-gray-50 dark:border-slate-700" onClick={() => { setSelection([]); setPopupPos(null); }}>닫기</button>
            </div>
          )}
        </div>

        {/* 할 일 섹션 */}
        <div className="bg-white dark:bg-[#1e293b] rounded-3xl shadow-sm dark:shadow-2xl p-6 md:p-8 flex-1 w-full border border-gray-100 dark:border-slate-800 lg:min-h-[500px] flex flex-col overflow-hidden transition-all">
          <div className="flex items-center justify-between mb-6 gap-2">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-3">
                <h2 className="text-2xl font-black text-gray-900 dark:text-slate-100 leading-none truncate">{dayjs(selectedDate).format("M월 D일")}</h2>
                {totalDayTime > 0 && (
                  <div className="flex items-center gap-1.5 bg-blue-50 dark:bg-blue-900/20 px-2.5 py-1 rounded-lg border border-blue-100 dark:border-blue-800/30">
                    <span className="text-xs">⏱️</span>
                    <span className="text-[11px] font-black text-blue-700 dark:text-blue-400 font-mono">{formatTime(totalDayTime)}</span>
                  </div>
                )}
                {currentStreak > 0 && (
                  <div className="flex items-center gap-1 bg-orange-100 dark:bg-orange-900/30 px-2 py-1 rounded-lg border border-orange-200 dark:border-orange-800/50 animate-bounce">
                    <span className="text-xs">🔥</span>
                    <span className="text-[10px] font-black text-orange-700 dark:text-orange-400">{currentStreak}일 연속!</span>
                  </div>
                )}
              </div>
              <p className="text-sm font-bold text-gray-400 dark:text-slate-500 uppercase tracking-tight">{dayjs(selectedDate).format("dddd")}</p>
            </div>
            {currentMarking && (
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span className={`text-[10px] md:text-[11px] font-black px-3 py-1 rounded-full shadow-sm border border-black/5 dark:border-white/5 ${
                  currentMarking.category === 'green' ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' :
                  currentMarking.category === 'blue' ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400' : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                }`}>
                  📍 {currentMarking.label}
                </span>
                {currentProgress && (
                  <div className="w-full h-1 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className={`h-full transition-all duration-500 ${currentMarking.category === 'green' ? 'bg-green-500' : currentMarking.category === 'blue' ? 'bg-blue-500' : 'bg-red-500'}`} style={{ width: `${currentProgress.percentage}%` }} />
                  </div>
                )}
              </div>
            )}
          </div>

          <form onSubmit={addTodo} className="flex flex-col gap-3 mb-8">
            <div className="flex gap-2">
              <input
                type="text"
                className="flex-1 px-4 md:px-5 py-3 border-2 border-gray-50 dark:border-slate-700 rounded-2xl focus:outline-none focus:border-blue-400 dark:focus:border-blue-500 text-sm bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-slate-200 font-bold transition-all min-w-0"
                placeholder="여기에 할 일을 적어주세요..."
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
              />
              <button type="submit" className="px-5 md:px-6 py-3 bg-blue-600 dark:bg-blue-700 text-white text-xs font-black rounded-2xl hover:bg-blue-700 dark:hover:bg-blue-600 shadow-lg shadow-blue-100 dark:shadow-none transition-all active:scale-95 shrink-0 flex items-center gap-1.5">
                추가
                <span className="opacity-50 font-medium text-[10px] bg-white/20 px-1.5 py-0.5 rounded-md border border-white/10">Enter ⏎</span>
              </button>
            </div>
            <div className="flex items-center gap-2 px-1">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">예상 소요 시간 (분)</span>
              <input
                type="number"
                min="0"
                placeholder="예: 60"
                className="w-20 px-3 py-1 border-2 border-gray-50 dark:border-slate-700 rounded-xl focus:outline-none focus:border-blue-400 text-[10px] bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-slate-200 font-bold transition-all"
                value={estimatedMins}
                onChange={(e) => setEstimatedMins(e.target.value)}
              />
            </div>
          </form>

          <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
              {todos.map(todo => {
                const displayTime = todo.timer_start ? todo.total_time + (now - todo.timer_start) : todo.total_time;
                const isOverEstimate = todo.estimated_time > 0 && displayTime > todo.estimated_time;
                const estimateProgress = todo.estimated_time > 0 ? Math.min((displayTime / todo.estimated_time) * 100, 100) : 0;
                
                return (
                  <li key={todo.id} className="flex flex-col gap-2 p-4 bg-gray-50 dark:bg-slate-800/50 rounded-2xl group hover:bg-white dark:hover:bg-slate-800 hover:shadow-xl transition-all border border-transparent hover:border-gray-100 dark:hover:border-slate-700 min-w-0">
                    <div className="flex items-start justify-between">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="checkbox"
                            checked={todo.completed}
                            onChange={() => invoke("toggle_todo", { id: todo.id, completed: !todo.completed }).then(fetchData)}
                            className="w-5 h-5 rounded-full border-2 border-gray-200 dark:border-slate-600 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0 mt-0.5"
                          />
                          <button onClick={() => toggleFocus(todo.id, todo.is_focus)} className={`p-1 rounded-lg transition-all hover:bg-gray-200 dark:hover:bg-slate-700 ${todo.is_focus ? 'opacity-100' : 'opacity-20 grayscale'}`} title={todo.is_focus ? "집중 과제 해제" : "집중 과제로 설정"}>
                            <span className="text-xs">🎯</span>
                          </button>
                        </div>
                        <span className={`text-sm font-bold transition-all break-words overflow-hidden ${todo.completed ? "line-through text-gray-300 dark:text-slate-600" : "text-gray-700 dark:text-slate-300"}`}>
                          {todo.task}
                        </span>
                      </div>
                      <button onClick={() => invoke("delete_todo", { id: todo.id }).then(fetchData)} className="p-1.5 text-gray-300 dark:text-slate-600 hover:text-red-500 dark:hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg shrink-0 ml-2">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                      </button>
                    </div>
                    
                    {todo.estimated_time > 0 && (
                      <div className="px-1 mt-1">
                        <div className="flex justify-between text-[8px] font-black uppercase mb-1">
                          <span className={isOverEstimate ? "text-red-500" : "text-gray-400"}>계획 대비 소요 시간</span>
                          <span className={isOverEstimate ? "text-red-500" : "text-gray-400"}>{Math.round((displayTime / todo.estimated_time) * 100)}%</span>
                        </div>
                        <div className="h-1 w-full bg-gray-200 dark:bg-slate-700 rounded-full overflow-hidden">
                          <div 
                            className={`h-full transition-all duration-300 ${isOverEstimate ? 'bg-red-500' : 'bg-blue-400'}`} 
                            style={{ width: `${estimateProgress}%` }} 
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between mt-1 pt-2 border-t border-gray-100 dark:border-slate-700/50">
                      <div className={`text-[10px] font-mono font-black ${todo.timer_start ? "text-blue-500 animate-pulse" : (isOverEstimate ? "text-red-500" : "text-gray-400 dark:text-slate-500")}`}>
                        {formatTime(displayTime)}
                        {todo.estimated_time > 0 && <span className="ml-1 opacity-50">/ {formatTime(todo.estimated_time)}</span>}
                      </div>
                      <div className="flex gap-1">
                        {!todo.timer_start ? (
                          <button onClick={() => startTimer(todo.id)} className="p-1.5 rounded-lg bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 transition-all" title="시작">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd" /></svg>
                          </button>
                        ) : (
                          <button onClick={() => stopTimer(todo.id)} className="p-1.5 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 transition-all" title="중지">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8 7a1 1 0 00-1 1v4a1 1 0 001 1h4a1 1 0 001-1V8a1 1 0 00-1-1H8z" clipRule="evenodd" /></svg>
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {todos.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center py-20 text-gray-300 dark:text-slate-700 opacity-50">
                <span className="text-5xl mb-4">🌈</span>
                <p className="text-xs font-black uppercase tracking-widest dark:text-slate-600">Everything is done!</p>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}

interface MonthlyStats {
  month: string;
  total_tasks: number;
  completed_tasks: number;
  percentage: number;
  category: string;
}

export default App;
