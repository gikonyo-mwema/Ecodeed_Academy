"""
═══════════════════════════════════════════════════════════════════════════════
USER URLS — Authentication and profile management endpoints.

URL routing for user-related API endpoints including registration, login,
profile management, and social authentication (Google).

═══════════════════════════════════════════════════════════════════════════════
ENDPOINTS
═══════════════════════════════════════════════════════════════════════════════

Authentication:
  POST   /users/register/              - Register new user
  POST   /users/login/                 - Login with email/password
  POST   /users/logout/                - Logout (invalidate tokens)
  POST   /users/token/refresh/         - Exchange refresh token for new access token
  
Profile Management:
  GET    /users/profile/               - Get current user profile
  PUT    /users/profile/update/        - Update profile (name, picture, bio)

User Management (Admin):
  GET    /users/                       - List all users
  GET    /users/{id}/                  - Get user details
  PATCH  /users/updateRole/{id}/       - Update user role
  DELETE /users/delete/{id}/           - Delete user account
  PATCH  /users/setActive/{id}/        - Deactivate / reactivate account

Password reset:
  POST   /password/reset/              - Email a reset link (same reply either way)
  POST   /password/reset/confirm/      - Set a new password from the link

Social Authentication:
  POST   /users/google/                - Google OAuth login

═══════════════════════════════════════════════════════════════════════════════
"""

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView
from . import views
from .admin_summary import AdminSummaryView
from .views import UserViewSet
from .social_auth import GoogleSignInView
from .password_reset import PasswordResetConfirmView, PasswordResetRequestView

router = DefaultRouter()
router.register(r'users', UserViewSet)

urlpatterns = [
        path('', include(router.urls)),
        path('register/', views.UserRegistrationView.as_view(), name='register'),
        path('login/', views.UserLoginView.as_view(), name='login'),
        path('logout/', views.LogoutView.as_view(), name='logout'),
        path('token/refresh/', TokenRefreshView.as_view(), name='token-refresh'),
        path('profile/', views.UserProfileView.as_view(), name='profile'),
        path('profile/update/', views.UserProfileUpdateView.as_view(), name='profile-update'),
        path('password/reset/', PasswordResetRequestView.as_view(), name='password-reset'),
        path('password/reset/confirm/', PasswordResetConfirmView.as_view(), name='password-reset-confirm'),

        # Social authentication
        path('google/', GoogleSignInView.as_view(), name='google-signin'),

        # Legacy / Dashboard mappings
        path('users/getUsers', UserViewSet.as_view({'get': 'getUsers'}), name='get-users'),
        path('users/delete/<int:pk>', UserViewSet.as_view({'delete': 'deleteUser'}), name='delete-user'),
        path('users/updateRole/<int:pk>', UserViewSet.as_view({'patch': 'updateRole'}), name='update-role'),
        path('users/setActive/<int:pk>', UserViewSet.as_view({'patch': 'setActive'}), name='set-active'),
        path('users/exportUsers', UserViewSet.as_view({'get': 'exportUsers'}), name='export-users'),
        path('admin/summary/', AdminSummaryView.as_view(), name='admin-summary'),
]

