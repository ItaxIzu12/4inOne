from django.urls import path, include
from rest_framework.routers import SimpleRouter
from .calendar_views import CalendarDetailView, CalendarListView, CalendarMemberView, ShareGivenView, ShareListView, ShareReceivedView
from .subscription_views import SubscriptionDetailView, SubscriptionEventsView, SubscriptionListView, SubscriptionRefreshView
from .planner_views import (
    DailyFocusViewSet, DeadlinesView, EventExceptionViewSet, MilestoneViewSet, NoteFolderViewSet, ProjectViewSet, ReminderViewSet, TagViewSet, TaskListViewSet,
    TaskTimeBlockViewSet,
)
from .views import EventViewSet, FileViewSet, NoteViewSet, SummaryView, TaskViewSet, TodayView

router = SimpleRouter()
router.register('events', EventViewSet, basename='organisation-event')
router.register('tasks', TaskViewSet, basename='organisation-task')
router.register('notes', NoteViewSet, basename='organisation-note')
router.register('files', FileViewSet, basename='organisation-file')
# Planner Phase 02 (08.12.2026)
router.register('event-exceptions', EventExceptionViewSet, basename='organisation-event-exception')
router.register('task-lists', TaskListViewSet, basename='organisation-task-list')
router.register('tags', TagViewSet, basename='organisation-tag')
router.register('note-folders', NoteFolderViewSet, basename='organisation-note-folder')
router.register('projects', ProjectViewSet, basename='organisation-project')
router.register('milestones', MilestoneViewSet, basename='organisation-milestone')
router.register('focus', DailyFocusViewSet, basename='organisation-focus')
router.register('reminders', ReminderViewSet, basename='organisation-reminder')
router.register('task-blocks', TaskTimeBlockViewSet, basename='organisation-task-block')
urlpatterns = [
    path('calendars/', CalendarListView.as_view(), name='organisation-calendars'),
    path('calendars/<int:pk>/', CalendarDetailView.as_view(), name='organisation-calendar'),
    path('calendars/<int:pk>/members/<int:user_id>/', CalendarMemberView.as_view(), name='organisation-calendar-member'),
    path('shares/', ShareListView.as_view(), name='organisation-shares'),
    # O3: Kalender-Abo (nur lesend)
    path('abos/', SubscriptionListView.as_view(), name='organisation-subscriptions'),
    path('abos/termine/', SubscriptionEventsView.as_view(), name='organisation-subscription-events'),
    path('abos/<int:pk>/', SubscriptionDetailView.as_view(), name='organisation-subscription'),
    path('abos/<int:pk>/aktualisieren/', SubscriptionRefreshView.as_view(), name='organisation-subscription-refresh'),
    path('shares/given/<int:user_id>/', ShareGivenView.as_view(), name='organisation-share-given'),
    path('shares/received/<int:user_id>/', ShareReceivedView.as_view(), name='organisation-share-received'),
    path('deadlines/', DeadlinesView.as_view(), name='organisation-deadlines'),
    path('today/', TodayView.as_view(), name='organisation-today'), path('summary/', SummaryView.as_view(), name='organisation-summary'), path('', include(router.urls))]
